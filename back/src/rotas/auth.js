import { createHmac, hkdfSync, randomBytes, randomInt } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { auditar, definirEmpresa, emTransacao } from '../banco.js';
import { codigoInvalido, ErroApi, muitasTentativas } from '../erros.js';
import { conferirSenha, gerarHash } from '../senha.js';
import { abrirSessao, buscarSessao, encerrarSessao, enviarCookie, exigirLogin, limparCookie, paraUsuario } from '../sessao.js';
import { esquemas, validar } from '../validacao.js';

const MINUTO = 60_000;
const VALIDADE_CODIGO_MS = 15 * MINUTO;

// shortcut: contagem na memória do processo (zera ao reiniciar); use um store comum ao rodar mais de uma instância.
const limitar = (minutos, limit, opcoes) => rateLimit({
  windowMs: minutos * MINUTO,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: () => { throw muitasTentativas(); },
  ...opcoes,
});

export function rotasAuth({ config, pool, limites, enviarCodigo }) {
  const rotas = Router();

  // Chave sorteada a cada início: o contador identifica a conta sem guardar o e-mail.
  const segredo = randomBytes(32);
  const chaveDaConta = (email) => createHmac('sha256', segredo).update(email).digest('base64');
  const keyGenerator = (req, res) => chaveDaConta(res.locals.corpo.email);
  const limitePorConta = limitar(15, limites.loginPorConta, {
    keyGenerator,
    // Só erros contam: quem acerta a senha não se bloqueia usando o sistema.
    skipSuccessfulRequests: true,
  });

  // Chave própria, derivada da principal: a mesma chave não serve a duas finalidades.
  const chaveCodigo = Buffer.from(hkdfSync('sha256', config.chaveCifra, '', 'codigo-recuperacao', 32));
  // O e-mail entra na conta para um código não valer em outra conta.
  const resumirCodigo = (email, codigo) => createHmac('sha256', chaveCodigo).update(`${email}\n${codigo}`).digest();

  // Valida antes do limite por conta, que precisa do e-mail já normalizado.
  const validarCorpo = (esquema) => (req, res, next) => {
    res.locals.corpo = validar(req, { body: esquema }).body;
    next();
  };

  rotas.post('/cadastro', limitar(60, limites.cadastroPorIp), async (req, res) => {
    const { body } = validar(req, { body: esquemas.cadastro });
    const senhaHash = await gerarHash(body.senha);
    // Conta e sessão na mesma transação: falhar no meio não deixa um cadastro pela metade.
    const { token, usuario } = await emTransacao(pool, null, async (cliente) => {
      const { rows: [conta] } = await cliente.query('select * from criar_conta($1, $2, $3, $4)',
        [body.nomeFuneraria, body.nome, body.email, senhaHash]);
      await definirEmpresa(cliente, conta.funeraria_id);
      return abrirSessao(cliente, req, conta, 'cadastro');
    });
    enviarCookie(res, config, token);
    res.status(201).json(usuario);
  });

  rotas.post('/login', limitar(15, limites.loginPorIp), validarCorpo(esquemas.login), limitePorConta, async (req, res) => {
    const { email, senha } = res.locals.corpo;
    const { rows: [conta] } = await pool.query('select * from buscar_login($1)', [email]);
    if (!await conferirSenha(senha, conta?.senha_hash)) {
      throw new ErroApi(401, 'credenciais_invalidas', 'E-mail ou senha incorretos.');
    }
    const { token, usuario } = await emTransacao(pool, conta.funeraria_id,
      (cliente) => abrirSessao(cliente, req, conta, 'login'));
    enviarCookie(res, config, token);
    res.json(usuario);
  });

  rotas.post('/recuperar', limitar(60, limites.codigoPorIp), validarCorpo(esquemas.recuperar),
    limitar(60, limites.codigoPorConta, { keyGenerator }), async (req, res) => {
      const { email } = res.locals.corpo;
      const codigo = String(randomInt(1_000_000)).padStart(6, '0');
      const { rows: [conta] } = await pool.query('select * from criar_recuperacao($1, $2, $3)',
        [email, resumirCodigo(email, codigo), new Date(Date.now() + VALIDADE_CODIGO_MS)]);
      // Responde sem esperar o envio: a demora revelaria que o e-mail existe. O erro do envio pode citar
      // o endereço, por isso só o código da falha vai para o log.
      if (conta) {
        enviarCodigo({ para: email, nome: conta.nome, codigo })
          .catch((erro) => console.error('Falha ao enviar e-mail de recuperação:', erro.code ?? erro.name));
      }
      res.status(204).end();
    });

  rotas.post('/redefinir', limitar(15, limites.codigoPorIp), validarCorpo(esquemas.redefinir), async (req, res) => {
    const { email, codigo, senha } = res.locals.corpo;
    const { rows: [{ redefinida }] } = await pool.query('select redefinir_senha($1, $2, $3) as redefinida',
      [email, resumirCodigo(email, codigo), await gerarHash(senha)]);
    if (!redefinida) throw codigoInvalido();
    // Quem errou a senha até bloquear a conta consegue entrar logo depois de redefinir.
    limitePorConta.resetKey(chaveDaConta(email));
    res.status(204).end();
  });

  // Sem exigir login: com a sessão já vencida, sair ainda precisa limpar o cookie.
  rotas.post('/logout', async (req, res) => {
    validar(req, {});
    const sessao = await buscarSessao(pool, req);
    if (sessao) {
      await emTransacao(pool, sessao.funeraria_id, async (cliente) => {
        await encerrarSessao(cliente, req);
        await auditar(cliente, sessao, 'logout', 'usuario', sessao.usuario_id);
      });
    }
    limparCookie(res, config);
    res.status(204).end();
  });

  rotas.get('/eu', exigirLogin(pool), (req, res) => {
    validar(req, {});
    res.json(paraUsuario(res.locals.sessao));
  });

  return rotas;
}
