import { Router } from 'express';
import { auditar, emTransacao } from '../banco.js';
import { naoEncontrado } from '../erros.js';
import { exigirDono } from '../sessao.js';
import { esquemas, validar } from '../validacao.js';

const COLUNAS = 'id, nome, valor_centavos as "valorCentavos"';

export function rotasValores({ pool }) {
  const rotas = Router();

  // A equipe toda lê: o preço aparece ao registrar um atendimento.
  rotas.get('/servicos', async (req, res) => {
    validar(req, {});
    const { rows } = await emTransacao(pool, res.locals.sessao,
      (cliente) => cliente.query(`select ${COLUNAS} from servicos order by nome`));
    res.json(rows);
  });

  rotas.post('/servicos', exigirDono, async (req, res) => {
    const { body } = validar(req, { body: esquemas.servico });
    const { sessao } = res.locals;
    const servico = await emTransacao(pool, sessao, async (cliente) => {
      const { rows } = await cliente.query(
        `insert into servicos (funeraria_id, nome, valor_centavos) values ($1, $2, $3) returning ${COLUNAS}`,
        [sessao.funeraria_id, body.nome, body.valorCentavos]);
      await auditar(cliente, sessao, 'criar', 'servico', rows[0].id);
      return rows[0];
    });
    res.status(201).json(servico);
  });

  // Vale para os próximos atendimentos: os já registrados guardam o preço do dia.
  rotas.patch('/servicos/:id', exigirDono, async (req, res) => {
    const { params: { id }, body } = validar(req, { params: esquemas.id, body: esquemas.precoServico });
    const { sessao } = res.locals;
    res.json(await emTransacao(pool, sessao, async (cliente) => {
      const { rows: [servico] } = await cliente.query(
        `update servicos set valor_centavos = $1 where id = $2 returning ${COLUNAS}`, [body.valorCentavos, id]);
      if (!servico) throw naoEncontrado();
      await auditar(cliente, sessao, 'alterar_preco', 'servico', id);
      return servico;
    }));
  });

  // Cancelados ficam de fora. O total cobre o filtro inteiro, mesmo quando a lista é cortada.
  rotas.get('/valores', exigirDono, async (req, res) => {
    const { query } = validar(req, { query: esquemas.filtroValores });
    const { rows } = await emTransacao(pool, res.locals.sessao, (cliente) => cliente.query(`
      select a.id, a.criado_em as "criadoEm", a.falecido_nome as "falecidoNome", s.nome as "servicoNome",
             a.forma_pagamento as "formaPagamento", a.valor_centavos as "valorCentavos",
             (count(*) over ())::int as quantidade, coalesce(sum(a.valor_centavos) over (), 0)::float8 as total
      from atendimentos a left join servicos s on s.id = a.servico_id
      where a.status <> 'cancelado'
        and ($1::uuid is null or a.servico_id = $1)
        and ($2::text is null or coalesce(a.forma_pagamento, 'indefinido') = $2)
        and ($3::timestamptz is null or a.criado_em >= $3)
        and ($4::timestamptz is null or a.criado_em < $4)
      order by a.criado_em desc
      limit 200`, [query.servicoId, query.formaPagamento, query.inicio, query.fim]));
    res.json({
      quantidade: rows[0]?.quantidade ?? 0,
      totalCentavos: rows[0]?.total ?? 0,
      itens: rows.map(({ quantidade, total, ...item }) => item),
    });
  });

  return rotas;
}
