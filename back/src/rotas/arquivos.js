import { randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import { auditar, emTransacao } from '../banco.js';
import { ErroApi, naoEncontrado } from '../erros.js';
import { esquemas, validar } from '../validacao.js';

const TAMANHO_MAXIMO = 10 * 1024 * 1024;
const POR_ATENDIMENTO = 20;

// Trecho do SELECT, usado também na ficha do atendimento. Nunca inclui o conteúdo.
export const COLUNAS_ARQUIVO = `f.id, f.nome, f.tipo, f.tamanho, u.nome as "enviadoPorNome", f.criado_em as "criadoEm"
  from arquivos f join usuarios u on u.id = f.enviado_por`;

// O tipo sai dos primeiros bytes, não do nome nem do que o navegador diz: uma página
// renomeada para .pdf seria aberta aqui e rodaria com a sessão de quem clicou.
export function descobrirTipo(bytes) {
  const comeca = (texto, posicao = 0) => bytes.toString('latin1', posicao, posicao + texto.length) === texto;
  if (comeca('%PDF-')) return 'application/pdf';
  if (comeca('\xff\xd8\xff')) return 'image/jpeg';
  if (comeca('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (comeca('RIFF') && comeca('WEBP', 8)) return 'image/webp';
}

// O nome vem codificado em um cabeçalho: na URL, ele acabaria em registros de acesso.
function lerNome(req) {
  let nome;
  try {
    nome = decodeURIComponent(req.get('x-nome-arquivo') ?? '');
  } catch {
    nome = '';
  }
  nome = nome.split(/[\\/]/).at(-1).replace(/\p{C}/gu, '').trim();
  if (!nome || nome.length > 200) {
    throw new ErroApi(400, 'validacao', 'O arquivo precisa ter um nome de até 200 caracteres.', { arquivo: 'Nome inválido.' });
  }
  return nome;
}

// O RLS só mostra arquivos de atendimentos que a pessoa enxerga: os próprios ou, para o dono, todos.
export function rotasArquivos({ pool, cifra }) {
  const rotas = Router();
  const contexto = (sessao, id) => ({ funerariaId: sessao.funeraria_id, id, campo: 'arquivo' });

  const receber = express.raw({ type: 'application/octet-stream', limit: TAMANHO_MAXIMO });

  rotas.post('/:id/arquivos', receber, async (req, res) => {
    const { params: { id }, body } = validar(req, { params: esquemas.id, body: esquemas.arquivo });
    const { sessao } = res.locals;
    const nome = lerNome(req);
    const tipo = descobrirTipo(body);
    if (!tipo) throw new ErroApi(400, 'validacao', 'Envie um PDF ou uma imagem JPG, PNG ou WebP.', { arquivo: 'Tipo não aceito.' });

    const arquivo = await emTransacao(pool, sessao, async (cliente) => {
      // A trava faz envios simultâneos contarem um de cada vez.
      const { rows: [visivel] } = await cliente.query('select 1 from atendimentos where id = $1 for update', [id]);
      if (!visivel) throw naoEncontrado();
      const { rows: [{ total }] } = await cliente.query('select count(*)::int as total from arquivos where atendimento_id = $1', [id]);
      if (total >= POR_ATENDIMENTO) {
        throw new ErroApi(409, 'limite_arquivos', `Cada atendimento aceita até ${POR_ATENDIMENTO} arquivos.`);
      }
      const arquivoId = randomUUID();
      await cliente.query(`
        insert into arquivos (id, funeraria_id, atendimento_id, nome, tipo, tamanho, conteudo, enviado_por)
        values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [arquivoId, sessao.funeraria_id, id, nome, tipo, body.length, cifra.cifrarBytes(body, contexto(sessao, arquivoId)), sessao.usuario_id]);
      // O id do atendimento, porque o arquivo pode ser excluído e o histórico perderia a ligação.
      await auditar(cliente, sessao, 'enviar', 'arquivo', id);
      const { rows } = await cliente.query(`select ${COLUNAS_ARQUIVO} where f.id = $1`, [arquivoId]);
      return rows[0];
    });
    res.status(201).json(arquivo);
  });

  rotas.get('/:id/arquivos/:arquivoId', async (req, res) => {
    const { id, arquivoId } = validar(req, { params: esquemas.idArquivo }).params;
    const { sessao } = res.locals;
    const arquivo = await emTransacao(pool, sessao, async (cliente) => {
      const { rows: [linha] } = await cliente.query(
        'select nome, tipo, conteudo from arquivos where id = $1 and atendimento_id = $2', [arquivoId, id]);
      if (!linha) throw naoEncontrado();
      await auditar(cliente, sessao, 'abrir', 'arquivo', id);
      return linha;
    });
    const conteudo = cifra.decifrarBytes(arquivo.conteudo, contexto(sessao, arquivoId));
    // Abre no navegador. O tipo foi conferido no envio, e o nosniff do helmet impede reinterpretar.
    res.set('Content-Type', arquivo.tipo);
    res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(arquivo.nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
    res.send(conteudo);
  });

  rotas.delete('/:id/arquivos/:arquivoId', async (req, res) => {
    const { id, arquivoId } = validar(req, { params: esquemas.idArquivo }).params;
    const { sessao } = res.locals;
    await emTransacao(pool, sessao, async (cliente) => {
      const { rowCount } = await cliente.query('delete from arquivos where id = $1 and atendimento_id = $2', [arquivoId, id]);
      if (!rowCount) throw naoEncontrado();
      await auditar(cliente, sessao, 'excluir', 'arquivo', id);
    });
    res.status(204).end();
  });

  return rotas;
}
