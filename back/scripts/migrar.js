import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const pasta = join(import.meta.dirname, '../../banco/migracoes');
// Opcional: npm run migrar -w back -- funeraria_teste
const database = process.argv[2] ?? process.env.PGDATABASE;

async function migrar() {
  // Sem isto o pg usaria o usuário do Windows e valores padrão, e a mensagem de erro confundiria.
  if (!database || !process.env.PGUSER || !process.env.PGPASSWORD) {
    throw new Error('Preencha back/.env.migracao (crie com "npm run configurar -w back").');
  }
  const cliente = new pg.Client({ database, connectionTimeoutMillis: 5000 });
  await cliente.connect();
  try {
    // Duas execuções ao mesmo tempo: a segunda espera e já encontra tudo aplicado.
    await cliente.query("select pg_advisory_lock(hashtext('funeraria_migracoes'))");
    await cliente.query(
      'create table if not exists migracoes (nome text primary key, aplicada_em timestamptz not null default now())');
    const { rows } = await cliente.query('select nome from migracoes');
    const aplicadas = new Set(rows.map((linha) => linha.nome));
    const pendentes = readdirSync(pasta).filter((nome) => nome.endsWith('.sql') && !aplicadas.has(nome)).sort();

    for (const nome of pendentes) {
      await cliente.query('begin');
      try {
        await cliente.query(readFileSync(join(pasta, nome), 'utf8'));
        await cliente.query('insert into migracoes (nome) values ($1)', [nome]);
        await cliente.query('commit');
      } catch (erro) {
        await cliente.query('rollback');
        throw new Error(`${nome}: ${erro.message}`);
      }
      console.log(`Aplicada: ${nome}`);
    }
    if (!pendentes.length) console.log('Nada a aplicar.');
  } finally {
    await cliente.end(); // Encerrar a conexão também solta o advisory lock.
  }
}

migrar().catch((erro) => {
  console.error('Migração não concluída:', erro.message || erro.code);
  process.exitCode = 1;
});
