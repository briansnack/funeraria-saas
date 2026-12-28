import { randomBytes, randomUUID } from 'node:crypto';
import { criarApp } from '../src/app.js';
import { criarPool } from '../src/banco.js';
import { lerConfig } from '../src/config.js';

// Usa PGHOST, PGPORT, PGUSER e PGPASSWORD do .env, mas com o banco de PGDATABASE_TESTE.
const database = process.env.PGDATABASE_TESTE ?? '';
if (!database.endsWith('_teste')) {
  throw new Error('Testes recusados: defina PGDATABASE_TESTE com um banco cujo nome termine em _teste (veja back/.env.example).');
}

export const ORIGEM = 'http://localhost:5173';
export const ambiente = {
  NODE_ENV: 'development',
  ORIGEM_FRONT: ORIGEM,
  CHAVE_CIFRA: randomBytes(32).toString('base64'),
  EMAIL_USUARIO: '',
  EMAIL_SENHA: '',
  PGDATABASE: database,
  PGUSER: process.env.PGUSER,
  PGPASSWORD: process.env.PGPASSWORD,
};
export const config = lerConfig(ambiente);
export const pool = criarPool({ database });

// Sobe a API em uma porta livre e devolve um cliente HTTP para ela.
export async function subir(opcoes) {
  const servidor = criarApp({ config, pool, ...opcoes }).listen(0, '127.0.0.1');
  await new Promise((pronto) => servidor.once('listening', pronto));
  const base = `http://127.0.0.1:${servidor.address().port}/api`;

  async function chamar(metodo, rota, { corpo, bytes, cookie, origem = ORIGEM, cabecalhos } = {}) {
    const headers = { ...cabecalhos };
    if (origem) headers.origin = origem;
    if (cookie) headers.cookie = cookie;
    if (corpo !== undefined) headers['content-type'] = 'application/json';
    const resposta = await fetch(base + rota, {
      method: metodo, headers, body: bytes ?? (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)),
    });
    const conteudo = Buffer.from(await resposta.arrayBuffer());
    const texto = conteudo.toString();
    const setCookie = resposta.headers.get('set-cookie');
    return {
      status: resposta.status, headers: resposta.headers, setCookie, texto,
      conteudo, corpo: resposta.headers.get('content-type')?.includes('json') ? JSON.parse(texto) : undefined, cookie: setCookie?.split(';')[0],
    };
  }
  return { chamar, fechar: () => new Promise((pronto) => servidor.close(pronto)) };
}

export const SENHA = 'Senha-ficticia-123';
export const novaConta = () => ({
  nomeFuneraria: 'Funerária Teste', nome: 'Pessoa Teste', email: `${randomUUID()}@exemplo.test`, senha: SENHA,
});

// CPFs fictícios, válidos só na conta dos dígitos.
export const CPF = '52998224725';
export const OUTRO_CPF = '11144477735';
export const TELEFONE = '11987654321';
// Cada empresa tem os próprios serviços; api.test.js troca esta marca pelo id de um deles.
export const SERVICO = 'servico-da-empresa';
export const dados = (extra) => ({
  falecidoNome: 'Falecido Teste', falecidoCpf: CPF, dataObito: '2026-02-28', responsavelNome: 'Responsável Teste',
  responsavelCpf: OUTRO_CPF, responsavelTelefone: TELEFONE, localSepultamento: null,
  sepultamentoEm: '2026-03-01T10:00:00-03:00', observacoes: null, servicoId: SERVICO, formaPagamento: 'pix', ...extra,
});
