import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { auditar, emTransacao } from '../banco.js';
import { naoEncontrado } from '../erros.js';
import { esquemas, validar } from '../validacao.js';
import { COLUNAS_ARQUIVO } from './arquivos.js';

const CIFRADOS = ['falecidoCpf', 'responsavelCpf', 'responsavelTelefone'];

// As consultas não filtram por empresa nem por funcionário porque o RLS já faz isso com os valores da transação:
// atendimento de colega se comporta como inexistente (404).
export function rotasAtendimentos({ pool, cifra }) {
  const rotas = Router();

  // Aplica cifrar ou decifrar aos campos sensíveis; o contexto prende cada valor ao seu lugar.
  const converter = (operacao, dados, funerariaId, id) => ({
    ...dados,
    ...Object.fromEntries(CIFRADOS.map((campo) =>
      [campo, dados[campo] === null ? null : operacao(dados[campo], { funerariaId, id, campo })])),
  });

  // Valores na ordem das colunas usada no INSERT e no UPDATE.
  const paraColunas = (dados, funerariaId, id) => {
    const d = converter(cifra.cifrar, dados, funerariaId, id);
    return [d.falecidoNome, d.falecidoCpf, d.dataObito, d.responsavelNome, d.responsavelCpf,
      d.responsavelTelefone, d.localSepultamento, d.sepultamentoEm, d.observacoes, d.servicoId, d.formaPagamento];
  };

  async function buscarVelorio(cliente, atendimentoId) {
    const { rows } = await cliente.query(`
      select v.id, v.sala_id as "salaId", s.nome as "salaNome", v.inicio, v.fim
      from velorios v join salas s on s.id = v.sala_id
      where v.atendimento_id = $1`, [atendimentoId]);
    return rows[0] ?? null;
  }

  // Cria ou troca o velório. Quem chama já conferiu que a pessoa enxerga o atendimento.
  async function marcarVelorio(cliente, sessao, id, { salaId, inicio, fim }) {
    // Quem impede o conflito é a restrição do banco. A trava só põe em fila as reservas da mesma sala,
    // pois duas simultâneas podem esperar uma pela outra e terminar em deadlock (erro 500).
    await cliente.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [salaId]);
    await cliente.query(`
      insert into velorios (funeraria_id, atendimento_id, sala_id, inicio, fim) values ($1, $2, $3, $4, $5)
      on conflict (atendimento_id, funeraria_id)
      do update set sala_id = excluded.sala_id, inicio = excluded.inicio, fim = excluded.fim`,
    [sessao.funeraria_id, id, salaId, inicio, fim]);
    // O id do atendimento, porque o velório pode ser removido e o histórico perderia a ligação.
    await auditar(cliente, sessao, 'agendar', 'velorio', id);
  }

  async function buscarAtendimento(cliente, funerariaId, id) {
    const { rows: [atendimento] } = await cliente.query(`
      select a.id, a.falecido_nome as "falecidoNome", a.falecido_cpf_cifrado as "falecidoCpf", a.data_obito as "dataObito",
             a.responsavel_nome as "responsavelNome", a.responsavel_cpf_cifrado as "responsavelCpf",
             a.responsavel_telefone_cifrado as "responsavelTelefone", a.local_sepultamento as "localSepultamento",
             a.sepultamento_em as "sepultamentoEm", a.observacoes, a.status,
             a.servico_id as "servicoId", s.nome as "servicoNome", a.valor_centavos as "valorCentavos",
             a.forma_pagamento as "formaPagamento", u.nome as "criadoPorNome",
             a.criado_em as "criadoEm", a.atualizado_em as "atualizadoEm"
      from atendimentos a
      join usuarios u on u.id = a.criado_por
      left join servicos s on s.id = a.servico_id
      where a.id = $1`, [id]);
    if (!atendimento) throw naoEncontrado();
    const { rows: documentos } = await cliente.query(
      'select id, nome, entregue from documentos where atendimento_id = $1 order by nome', [id]);
    const { rows: arquivos } = await cliente.query(`select ${COLUNAS_ARQUIVO} where f.atendimento_id = $1 order by f.criado_em, f.id`, [id]);
    return {
      ...converter(cifra.decifrar, atendimento, funerariaId, id),
      documentos,
      arquivos,
      velorio: await buscarVelorio(cliente, id),
    };
  }

  rotas.get('/', async (req, res) => {
    const { query } = validar(req, { query: esquemas.filtroAtendimentos });
    const { rows } = await emTransacao(pool, res.locals.sessao, (cliente) => cliente.query(`
      select a.id, a.falecido_nome as "falecidoNome", a.responsavel_nome as "responsavelNome",
             a.data_obito as "dataObito", a.status, a.criado_em as "criadoEm",
             a.valor_centavos as "valorCentavos", u.nome as "criadoPorNome",
             d.entregues as "documentosEntregues", d.total as "documentosTotal"
      from atendimentos a
      join usuarios u on u.id = a.criado_por
      cross join lateral (
        select (count(*) filter (where entregue))::int as entregues, count(*)::int as total
        from documentos where atendimento_id = a.id
      ) d
      where ($1::text is null or a.status = $1) and ($2::uuid is null or a.criado_por = $2)
      order by a.criado_em desc
      limit 200`, [query.status, query.usuarioId]));
    res.json(rows);
  });

  rotas.post('/', async (req, res) => {
    const { body } = validar(req, { body: esquemas.novoAtendimento });
    const { sessao } = res.locals;
    // Gerado aqui, e não pelo banco, porque o id participa da cifra antes do INSERT.
    const id = randomUUID();
    const atendimento = await emTransacao(pool, sessao, async (cliente) => {
      await cliente.query(`
        insert into atendimentos (id, funeraria_id, falecido_nome, falecido_cpf_cifrado, data_obito, responsavel_nome,
          responsavel_cpf_cifrado, responsavel_telefone_cifrado, local_sepultamento, sepultamento_em, observacoes, servico_id, forma_pagamento, criado_por)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [id, sessao.funeraria_id, ...paraColunas(body, sessao.funeraria_id, id), sessao.usuario_id]);
      await auditar(cliente, sessao, 'criar', 'atendimento', id);
      // Sala ocupada desfaz tudo: a pessoa escolhe outro horário sem deixar um registro pela metade.
      if (body.velorio) await marcarVelorio(cliente, sessao, id, body.velorio);
      return buscarAtendimento(cliente, sessao.funeraria_id, id);
    });
    res.status(201).json(atendimento);
  });

  rotas.get('/:id', async (req, res) => {
    const { id } = validar(req, { params: esquemas.id }).params;
    const { sessao } = res.locals;
    res.json(await emTransacao(pool, sessao, async (cliente) => {
      const atendimento = await buscarAtendimento(cliente, sessao.funeraria_id, id);
      // Leitura também é registrada, porque esta tela mostra CPF e telefone.
      await auditar(cliente, sessao, 'visualizar', 'atendimento', id);
      return atendimento;
    }));
  });

  rotas.put('/:id', async (req, res) => {
    const { params: { id }, body } = validar(req, { params: esquemas.id, body: esquemas.alteracaoAtendimento });
    const { sessao } = res.locals;
    res.json(await emTransacao(pool, sessao, async (cliente) => {
      // A trava garante que o status anterior registrado no histórico é o que valia mesmo.
      const { rows: [anterior] } = await cliente.query('select status from atendimentos where id = $1 for update', [id]);
      if (!anterior) throw naoEncontrado();
      // Ao cancelar, um gatilho do banco remove o velório e libera a sala.
      await cliente.query(`
        update atendimentos set falecido_nome = $3, falecido_cpf_cifrado = $4, data_obito = $5, responsavel_nome = $6,
          responsavel_cpf_cifrado = $7, responsavel_telefone_cifrado = $8, local_sepultamento = $9,
          sepultamento_em = $10, observacoes = $11, servico_id = coalesce($12, servico_id), forma_pagamento = $13, status = $2
        where id = $1`, [id, body.status, ...paraColunas(body, sessao.funeraria_id, id)]);
      const acao = anterior.status === body.status ? 'alterar' : `situacao_${body.status}`;
      await auditar(cliente, sessao, acao, 'atendimento', id);
      return buscarAtendimento(cliente, sessao.funeraria_id, id);
    }));
  });

  rotas.patch('/:id/documentos/:documentoId', async (req, res) => {
    const { params, body } = validar(req, { params: esquemas.idDocumento, body: esquemas.documento });
    const { sessao } = res.locals;
    res.json(await emTransacao(pool, sessao, async (cliente) => {
      const { rows: [documento] } = await cliente.query(
        'update documentos set entregue = $1 where id = $2 and atendimento_id = $3 returning id, nome, entregue',
        [body.entregue, params.documentoId, params.id]);
      if (!documento) throw naoEncontrado();
      await auditar(cliente, sessao, body.entregue ? 'entregar' : 'desmarcar', 'documento', documento.id);
      return documento;
    }));
  });

  rotas.put('/:id/velorio', async (req, res) => {
    const { params: { id }, body } = validar(req, { params: esquemas.id, body: esquemas.velorio });
    const { sessao } = res.locals;
    res.json(await emTransacao(pool, sessao, async (cliente) => {
      const { rows: [visivel] } = await cliente.query('select 1 from atendimentos where id = $1', [id]);
      if (!visivel) throw naoEncontrado();
      await marcarVelorio(cliente, sessao, id, body);
      return buscarVelorio(cliente, id);
    }));
  });

  rotas.delete('/:id/velorio', async (req, res) => {
    const { id } = validar(req, { params: esquemas.id }).params;
    const { sessao } = res.locals;
    await emTransacao(pool, sessao, async (cliente) => {
      const { rows: [velorio] } = await cliente.query('delete from velorios where atendimento_id = $1 returning id', [id]);
      if (!velorio) throw naoEncontrado();
      await auditar(cliente, sessao, 'remover', 'velorio', id);
    });
    res.status(204).end();
  });

  return rotas;
}
