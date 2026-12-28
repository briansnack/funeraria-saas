import pg from 'pg';

// date fica como texto AAAA-MM-DD: virar Date aplicaria fuso e poderia mudar o dia do óbito.
pg.types.setTypeParser(pg.types.builtins.DATE, (texto) => texto);

// Servidor, usuário e senha vêm das variáveis PG*, que o pg lê sozinho.
export function criarPool(opcoes) {
  const pool = new pg.Pool({
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10_000,
    query_timeout: 15_000,
    idle_in_transaction_session_timeout: 10_000,
    ...opcoes,
  });
  // Sem este ouvinte, uma conexão ociosa que cai derrubaria o processo.
  pool.on('error', (erro) => console.error('Conexão ociosa com o banco caiu:', erro.code));
  return pool;
}

// O RLS não vale para superusuário, BYPASSRLS nem dono (ou membro do dono) das tabelas.
// Subir com um papel desses misturaria os dados das empresas sem nenhum erro aparente.
export async function conferirPapel(pool) {
  const { rows: [papel] } = await pool.query(`
    select r.rolsuper or r.rolbypassrls or exists (
             select from pg_class c
             where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
               and pg_has_role(c.relowner, 'MEMBER')
           ) as ignora_rls,
           to_regclass('public.atendimentos') is null as sem_tabelas
    from pg_roles r where r.rolname = current_user`);
  if (papel.ignora_rls) throw new Error('O papel do banco ignora o isolamento entre empresas. Use funeraria_app em PGUSER.');
  if (papel.sem_tabelas) throw new Error('Banco sem tabelas. Rode "npm run migrar -w back".');
}

// Diz ao RLS a empresa, a pessoa e o papel. Sem papel, a pessoa só enxerga os próprios atendimentos.
// "true" limita os valores à transação: a conexão volta ao pool sem ninguém definido.
export const definirAcesso = (cliente, sessao) =>
  cliente.query(`
    select set_config('app.funeraria_id', $1, true), set_config('app.usuario_id', $2, true), set_config('app.papel', $3, true)`,
  [sessao?.funeraria_id ?? '', sessao?.usuario_id ?? '', sessao?.papel ?? '']);

// Todo acesso a dados de empresa passa por aqui. A sessão vem do banco, nunca da requisição.
export async function emTransacao(pool, sessao, executar) {
  const cliente = await pool.connect();
  let falhaNaConexao;
  try {
    await cliente.query('begin');
    await definirAcesso(cliente, sessao);
    const resultado = await executar(cliente);
    await cliente.query('commit');
    return resultado;
  } catch (erro) {
    await cliente.query('rollback').catch((falha) => { falhaNaConexao = falha; });
    throw erro;
  } finally {
    // Com erro, o pool descarta a conexão em vez de reaproveitar uma transação aberta.
    cliente.release(falhaNaConexao);
  }
}

// Só ids: a auditoria não guarda dado pessoal. Sem RETURNING, pois a API não pode ler a tabela.
export const auditar = (cliente, usuario, acao, entidade, entidadeId) =>
  cliente.query(
    'insert into auditoria (funeraria_id, usuario_id, acao, entidade, entidade_id) values ($1, $2, $3, $4, $5)',
    [usuario.funeraria_id, usuario.usuario_id, acao, entidade, entidadeId]);
