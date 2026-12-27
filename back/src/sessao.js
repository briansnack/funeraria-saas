import { createHash, randomBytes } from 'node:crypto';
import { auditar } from './banco.js';
import { ErroApi } from './erros.js';

const DURACAO_MS = 8 * 60 * 60 * 1000;

// O banco guarda só o SHA-256. Basta um hash rápido porque o token já tem 256 bits aleatórios.
const resumir = (token) => createHash('sha256').update(token).digest();

// Aceita apenas o formato que a API gera; qualquer outra coisa é tratada como ausência de sessão.
const lerToken = (req) => req.headers.cookie?.match(/(?:^|;\s*)sessao=([\w-]{43})(?:;|$)/)?.[1];

const opcoesCookie = (config) => ({ httpOnly: true, sameSite: 'strict', secure: config.producao, path: '/api' });

export const paraUsuario = (sessao) => ({
  id: sessao.usuario_id,
  nome: sessao.nome,
  email: sessao.email,
  papel: sessao.papel,
  funeraria: { id: sessao.funeraria_id, nome: sessao.funeraria_nome },
});

export async function buscarSessao(banco, req) {
  const token = lerToken(req);
  if (!token) return undefined;
  const { rows } = await banco.query('select * from buscar_sessao($1)', [resumir(token)]);
  return rows[0];
}

export async function encerrarSessao(cliente, req) {
  const token = lerToken(req);
  if (token) await cliente.query('select encerrar_sessao($1)', [resumir(token)]);
}

// Roda na transação de quem chama. O cookie só é enviado depois do commit.
export async function abrirSessao(cliente, req, conta, acao) {
  // Token sempre novo e o anterior revogado: um cookie plantado antes do login não ganha acesso.
  await encerrarSessao(cliente, req);
  const token = randomBytes(32).toString('base64url');
  await cliente.query('select criar_sessao($1, $2, $3)',
    [conta.usuario_id, resumir(token), new Date(Date.now() + DURACAO_MS)]);
  const { rows: [sessao] } = await cliente.query('select * from buscar_sessao($1)', [resumir(token)]);
  await auditar(cliente, sessao, acao, 'usuario', sessao.usuario_id);
  return { token, usuario: paraUsuario(sessao) };
}

export const enviarCookie = (res, config, token) =>
  res.cookie('sessao', token, { ...opcoesCookie(config), maxAge: DURACAO_MS });
export const limparCookie = (res, config) => res.clearCookie('sessao', opcoesCookie(config));

// Usado depois de exigirLogin. O papel vem do banco a cada requisição, nunca do navegador.
export const exigirDono = (req, res, next) => {
  if (res.locals.sessao.papel !== 'dono') throw new ErroApi(403, 'sem_permissao', 'Só o dono da funerária tem acesso a esta área.');
  next();
};

export const exigirLogin = (pool) => async (req, res, next) => {
  const sessao = await buscarSessao(pool, req);
  if (!sessao) throw new ErroApi(401, 'nao_autenticado', 'Entre na sua conta para continuar.');
  // Única fonte da empresa usada nas consultas.
  res.locals.sessao = sessao;
  next();
};
