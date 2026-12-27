import { criarApp } from './app.js';
import { conferirPapel, criarPool } from './banco.js';
import { lerConfig } from './config.js';

async function iniciar() {
  const config = lerConfig(process.env);
  const pool = criarPool();
  try {
    await conferirPapel(pool);
  } catch (erro) {
    await pool.end();
    throw erro;
  }

  const servidor = criarApp({ config, pool }).listen(config.porta, config.host, (erro) => {
    if (erro) {
      console.error('A API não iniciou:', erro.code);
      process.exit(1);
    }
    console.log(`API em http://${config.host}:${config.porta}/api`);
  });

  const encerrar = () => {
    // Termina o que está em andamento; se algo travar, sai mesmo assim.
    setTimeout(() => process.exit(1), 10_000).unref();
    servidor.close(() => pool.end());
  };
  process.once('SIGINT', encerrar);
  process.once('SIGTERM', encerrar);
}

iniciar().catch((erro) => {
  console.error('A API não iniciou:', erro.message || erro.code);
  process.exitCode = 1;
});
