import { randomUUID } from 'node:crypto';
import express, { Router } from 'express';
import { auditar, emTransacao } from '../banco.js';
import { ErroApi, naoEncontrado } from '../erros.js';
import { esquemas, validar } from '../validacao.js';

const TAMANHO_MAXIMO = 10 * 1024 * 1024;

// Documentos de um atendimento, ou só um deles, com os dados do arquivo quando há. Nunca traz o conteúdo.
export async function buscarDocumentos(cliente, atendimentoId, documentoId = null) {
  const { rows } = await cliente.query(`
    select d.id, d.nome, d.entregue, f.nome as arquivo, f.tamanho, f.criado_em as "criadoEm", u.nome as "enviadoPorNome"
    from documentos d
    left join arquivos f on f.documento_id = d.id
    left join usuarios u on u.id = f.enviado_por
    where d.atendimento_id = $1 and ($2::uuid is null or d.id = $2)
    order by d.nome`, [atendimentoId, documentoId]);
  return rows.map(({ id, nome, entregue, arquivo, ...resto }) =>
    ({ id, nome, entregue, arquivo: arquivo === null ? null : { nome: arquivo, ...resto } }));
}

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

  // Envia o primeiro arquivo do documento ou troca o que existe. O antigo é apagado de vez.
  rotas.put('/:id/documentos/:documentoId/arquivo', receber, async (req, res) => {
    const { params: { id, documentoId }, body } = validar(req, { params: esquemas.idDocumento, body: esquemas.arquivo });
    const { sessao } = res.locals;
    const nome = lerNome(req);
    const tipo = descobrirTipo(body);
    if (!tipo) throw new ErroApi(400, 'validacao', 'Envie um PDF ou uma imagem JPG, PNG ou WebP.', { arquivo: 'Tipo não aceito.' });

    res.json(await emTransacao(pool, sessao, async (cliente) => {
      // Só o envio marca como entregue. O update também trava a linha: dois envios juntos viram um envio e uma troca.
      const { rowCount } = await cliente.query(
        'update documentos set entregue = true where id = $1 and atendimento_id = $2', [documentoId, id]);
      if (!rowCount) throw naoEncontrado();
      const { rowCount: antigos } = await cliente.query('delete from arquivos where documento_id = $1', [documentoId]);
      const arquivoId = randomUUID();
      await cliente.query(`
        insert into arquivos (id, funeraria_id, atendimento_id, documento_id, nome, tipo, tamanho, conteudo, enviado_por)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [arquivoId, sessao.funeraria_id, id, documentoId, nome, tipo, body.length,
        cifra.cifrarBytes(body, contexto(sessao, arquivoId)), sessao.usuario_id]);
      await auditar(cliente, sessao, antigos ? 'trocar' : 'enviar', 'documento', documentoId);
      const [documento] = await buscarDocumentos(cliente, id, documentoId);
      return documento;
    }));
  });

  rotas.get('/:id/documentos/:documentoId/arquivo', async (req, res) => {
    const { id, documentoId } = validar(req, { params: esquemas.idDocumento }).params;
    const { sessao } = res.locals;
    const arquivo = await emTransacao(pool, sessao, async (cliente) => {
      const { rows: [linha] } = await cliente.query(
        'select id, nome, tipo, conteudo from arquivos where documento_id = $1 and atendimento_id = $2', [documentoId, id]);
      if (!linha) throw naoEncontrado();
      await auditar(cliente, sessao, 'abrir', 'documento', documentoId);
      return linha;
    });
    const conteudo = cifra.decifrarBytes(arquivo.conteudo, contexto(sessao, arquivo.id));
    // Abre no navegador. O tipo foi conferido no envio, e o nosniff do helmet impede reinterpretar.
    res.set('Content-Type', arquivo.tipo);
    res.set('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(arquivo.nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
    res.send(conteudo);
  });

  return rotas;
}
