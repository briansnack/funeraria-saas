import { Router } from 'express';
import { auditar, emTransacao } from '../banco.js';
import { esquemas, validar } from '../validacao.js';

// As consultas não filtram por empresa nem por funcionário porque o RLS já faz isso com os valores da transação.
export function rotasSalas({ pool }) {
  const rotas = Router();

  rotas.get('/salas', async (req, res) => {
    validar(req, {});
    const { rows } = await emTransacao(pool, res.locals.sessao,
      (cliente) => cliente.query('select id, nome from salas order by nome'));
    res.json(rows);
  });

  rotas.post('/salas', async (req, res) => {
    const { body } = validar(req, { body: esquemas.sala });
    const { sessao } = res.locals;
    const sala = await emTransacao(pool, sessao, async (cliente) => {
      const { rows } = await cliente.query(
        'insert into salas (funeraria_id, nome) values ($1, $2) returning id, nome', [sessao.funeraria_id, body.nome]);
      await auditar(cliente, sessao, 'criar', 'sala', rows[0].id);
      return rows[0];
    });
    res.status(201).json(sala);
  });

  rotas.get('/agenda', async (req, res) => {
    const { query } = validar(req, { query: esquemas.periodo });
    const { rows } = await emTransacao(pool, res.locals.sessao, (cliente) => cliente.query(`
      select v.id, v.atendimento_id as "atendimentoId", a.falecido_nome as "falecidoNome",
             v.sala_id as "salaId", s.nome as "salaNome", v.inicio, v.fim
      from velorios v
      join atendimentos a on a.id = v.atendimento_id
      join salas s on s.id = v.sala_id
      where v.inicio < $2 and v.fim > $1
      order by v.inicio`, [query.inicio, query.fim]));
    res.json(rows);
  });

  // Todas as salas, com os horários já tomados no período. Não diz de quem é a reserva,
  // porque ela pode ser do atendimento de um colega.
  rotas.get('/disponibilidade', async (req, res) => {
    const { query } = validar(req, { query: esquemas.disponibilidade });
    const { rows } = await emTransacao(pool, res.locals.sessao, (cliente) => cliente.query(`
      select s.id, s.nome, coalesce(
        json_agg(json_build_object('inicio', h.inicio, 'fim', h.fim) order by h.inicio) filter (where h.sala_id is not null), '[]'
      ) as ocupada
      from salas s left join horarios_ocupados($1, $2, $3) h on h.sala_id = s.id
      group by s.id, s.nome order by s.nome`, [query.inicio, query.fim, query.atendimentoId]));
    res.json(rows);
  });

  return rotas;
}
