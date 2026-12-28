import { Router } from 'express';
import { auditar, emTransacao } from '../banco.js';
import { naoEncontrado } from '../erros.js';
import { gerarHash } from '../senha.js';
import { exigirDono } from '../sessao.js';
import { esquemas, validar } from '../validacao.js';

const POR_PAGINA = 50;
// Vendas de cada pessoa: o que ela registrou, sem os cancelados, como na página de valores.
const COLUNAS = `id, nome, email, papel, ativo, criado_em as "criadoEm",
  (select count(*)::int from atendimentos a where a.criado_por = usuarios.id and a.status <> 'cancelado') as vendas,
  (select coalesce(sum(a.valor_centavos), 0)::float8 from atendimentos a
   where a.criado_por = usuarios.id and a.status <> 'cancelado') as "vendidoCentavos"`;
// Entradas, saídas e consultas continuam gravadas no banco, para investigar um acesso indevido,
// mas não aparecem na tela: ali interessa o que foi mudado.
const FORA_DO_HISTORICO = ['login', 'logout', 'visualizar', 'abrir'];

// Equipe e histórico: só o dono da funerária. O RLS limita tudo à empresa dele.
export function rotasEquipe({ pool }) {
  const rotas = Router();

  rotas.get('/usuarios', exigirDono, async (req, res) => {
    validar(req, {});
    const { rows } = await emTransacao(pool, res.locals.sessao,
      (cliente) => cliente.query(`select ${COLUNAS} from usuarios order by nome, id`));
    res.json(rows);
  });

  rotas.post('/usuarios', exigirDono, async (req, res) => {
    const { body } = validar(req, { body: esquemas.usuario });
    const { sessao } = res.locals;
    const senhaHash = await gerarHash(body.senha);
    const usuario = await emTransacao(pool, sessao, async (cliente) => {
      // O papel não é enviado: o banco sempre cria como funcionário.
      const { rows } = await cliente.query(
        `insert into usuarios (funeraria_id, nome, email, senha_hash) values ($1, $2, $3, $4) returning ${COLUNAS}`,
        [sessao.funeraria_id, body.nome, body.email, senhaHash]);
      await auditar(cliente, sessao, 'criar', 'usuario', rows[0].id);
      return rows[0];
    });
    res.status(201).json(usuario);
  });

  rotas.patch('/usuarios/:id', exigirDono, async (req, res) => {
    const { params: { id }, body } = validar(req, { params: esquemas.id, body: esquemas.acessoUsuario });
    const { sessao } = res.locals;
    res.json(await emTransacao(pool, sessao, async (cliente) => {
      // Só funcionário: a funerária nunca fica sem dono ativo.
      const { rows: [usuario] } = await cliente.query(
        `update usuarios set ativo = $1 where id = $2 and papel = 'funcionario' returning ${COLUNAS}`, [body.ativo, id]);
      if (!usuario) throw naoEncontrado();
      await auditar(cliente, sessao, body.ativo ? 'reativar' : 'desativar', 'usuario', id);
      return usuario;
    }));
  });

  rotas.get('/historico', exigirDono, async (req, res) => {
    const { query } = validar(req, { query: esquemas.filtroHistorico });
    // Página pelo último item visto, e não por número: registros novos não repetem nem escondem linhas.
    // Busca um a mais só para saber se existe próxima página.
    const { rows } = await emTransacao(pool, res.locals.sessao, (cliente) => cliente.query(`
      select h.id, h.criado_em as "criadoEm", u.nome as "usuarioNome", h.acao, h.entidade,
             a.id as "atendimentoId", coalesce(a.falecido_nome, s.nome, sv.nome, alvo.nome) as "alvoNome", d.nome as "documentoNome"
      from auditoria h
      join usuarios u on u.id = h.usuario_id
      left join documentos d on h.entidade = 'documento' and d.id = h.entidade_id
      -- Registros antigos de velório guardam o id do velório; os atuais, o do atendimento, que não se perde na remoção.
      left join velorios v on h.entidade = 'velorio' and v.id = h.entidade_id
      left join atendimentos a on a.id = case h.entidade
        when 'atendimento' then h.entidade_id
        when 'documento' then d.atendimento_id
        when 'velorio' then coalesce(v.atendimento_id, h.entidade_id)
        when 'arquivo' then h.entidade_id
      end
      left join salas s on h.entidade = 'sala' and s.id = h.entidade_id
      left join servicos sv on h.entidade = 'servico' and sv.id = h.entidade_id
      left join usuarios alvo on h.entidade = 'usuario' and alvo.id = h.entidade_id
      where ($1::uuid is null or h.usuario_id = $1)
        and h.acao <> all($3)
        and ($2::uuid is null or (h.criado_em, h.id) < (select criado_em, id from auditoria where id = $2))
      order by h.criado_em desc, h.id desc
      limit ${POR_PAGINA + 1}`, [query.usuarioId, query.antes, FORA_DO_HISTORICO]));
    const itens = rows.slice(0, POR_PAGINA);
    res.json({ itens, proximo: rows.length > POR_PAGINA ? itens.at(-1).id : null });
  });

  return rotas;
}
