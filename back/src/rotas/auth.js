import { createHmac, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { auditar, definirEmpresa, emTransacao } from '../banco.js';
import { ErroApi, muitasTentativas } from '../erros.js';
import { conferirSenha, gerarHash } from '../senha.js';
import { abrirSessao, buscarSessao, encerrarSessao, enviarCookie, exigirLogin, limparCookie, paraUsuario } from '../sessao.js';
import { esquemas, validar } from '../validacao.js';

const MINUTO = 60_000;

// shortcut: contagem na memória do processo (zera ao reiniciar); use um store comum ao rodar mais de uma instância.
const limitar = (minutos, limit, opcoes) => rateLimit({
  windowMs: minutos * MINUTO,
  limit,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  handler: () => { throw muitasTentativas(); },
  ...opcoes,
});

export function rotasAuth({ config, pool, limites }) {
  const rotas = Router();

  // Chave sorteada a cada início: o contador identifica a conta sem guardar o e-mail.
  const segredo = randomBytes(32);
  const limitePorConta = limitar(15, limites.loginPorConta, {
    keyGenerator: (req, res) => createHmac('sha256', segredo).update(res.locals.credenciais.email).digest('base64'),
    // Só erros contam: quem acerta a senha não se bloqueia usando o sistema.
    skipSuccessfulRequests: true,
  });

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

  const validarLogin = (req, res, next) => {
    res.locals.credenciais = validar(req, { body: esquemas.login }).body;
    next();
  };
  rotas.post('/login', limitar(15, limites.loginPorIp), validarLogin, limitePorConta, async (req, res) => {
    const { email, senha } = res.locals.credenciais;
    const { rows: [conta] } = await pool.query('select * from buscar_login($1)', [email]);
    if (!await conferirSenha(senha, conta?.senha_hash)) {
      throw new ErroApi(401, 'credenciais_invalidas', 'E-mail ou senha incorretos.');
    }
    const { token, usuario } = await emTransacao(pool, conta.funeraria_id,
      (cliente) => abrirSessao(cliente, req, conta, 'login'));
    enviarCookie(res, config, token);
    res.json(usuario);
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
