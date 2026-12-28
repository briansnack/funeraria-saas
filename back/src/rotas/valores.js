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

  // Cancelados ficam de fora. Os grupos cobrem o filtro inteiro, mesmo quando a lista é cortada;
  // o total sai deles, então os gráficos sempre fecham com o número grande da tela.
  rotas.get('/valores', exigirDono, async (req, res) => {
    const { query } = validar(req, { query: esquemas.filtroValores });
    const filtro = `
      where a.status <> 'cancelado'
        and ($1::uuid is null or a.servico_id = $1)
        and ($2::text is null or coalesce(a.forma_pagamento, 'indefinido') = $2)
        and ($3::timestamptz is null or a.criado_em >= $3)
        and ($4::timestamptz is null or a.criado_em < $4)
        and ($5::uuid is null or a.criado_por = $5)`;
    const valores = [query.servicoId, query.formaPagamento, query.inicio, query.fim, query.usuarioId];
    res.json(await emTransacao(pool, res.locals.sessao, async (cliente) => {
      const { rows: grupos } = await cliente.query(`
        select a.servico_id as "servicoId", a.criado_por as "usuarioId", a.forma_pagamento as "formaPagamento",
               count(*)::int as quantidade, coalesce(sum(a.valor_centavos), 0)::float8 as "valorCentavos"
        from atendimentos a ${filtro}
        group by a.servico_id, a.criado_por, a.forma_pagamento`, valores);
      const { rows: itens } = await cliente.query(`
        select a.id, a.criado_em as "criadoEm", a.falecido_nome as "falecidoNome", u.nome as "criadoPorNome",
               s.nome as "servicoNome", a.forma_pagamento as "formaPagamento", a.valor_centavos as "valorCentavos"
        from atendimentos a
        join usuarios u on u.id = a.criado_por
        left join servicos s on s.id = a.servico_id ${filtro}
        order by a.criado_em desc
        limit 200`, valores);
      const somar = (campo) => grupos.reduce((soma, grupo) => soma + grupo[campo], 0);
      return { quantidade: somar('quantidade'), totalCentavos: somar('valorCentavos'), grupos, itens };
    }));
  });

  return rotas;
}
