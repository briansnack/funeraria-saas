import { Router } from 'express';
import { auditar, emTransacao } from '../banco.js';
import { esquemas, validar } from '../validacao.js';

// As consultas não filtram por empresa porque o RLS já faz isso com o valor definido na transação.
export function rotasSalas({ pool }) {
  const rotas = Router();

  rotas.get('/salas', async (req, res) => {
    validar(req, {});
    const { rows } = await emTransacao(pool, res.locals.sessao.funeraria_id,
      (cliente) => cliente.query('select id, nome from salas order by nome'));
    res.json(rows);
  });

  rotas.post('/salas', async (req, res) => {
    const { body } = validar(req, { body: esquemas.sala });
    const { sessao } = res.locals;
    const sala = await emTransacao(pool, sessao.funeraria_id, async (cliente) => {
      const { rows } = await cliente.query(
        'insert into salas (funeraria_id, nome) values ($1, $2) returning id, nome', [sessao.funeraria_id, body.nome]);
      await auditar(cliente, sessao, 'criar', 'sala', rows[0].id);
      return rows[0];
    });
    res.status(201).json(sala);
  });

  rotas.get('/agenda', async (req, res) => {
    const { query } = validar(req, { query: esquemas.periodo });
    const { rows } = await emTransacao(pool, res.locals.sessao.funeraria_id, (cliente) => cliente.query(`
      select v.id, v.atendimento_id as "atendimentoId", a.falecido_nome as "falecidoNome",
             v.sala_id as "salaId", s.nome as "salaNome", v.inicio, v.fim
      from velorios v
      join atendimentos a on a.id = v.atendimento_id
      join salas s on s.id = v.sala_id
      where v.inicio < $2 and v.fim > $1
      order by v.inicio`, [query.inicio, query.fim]));
    res.json(rows);
  });

  return rotas;
}
