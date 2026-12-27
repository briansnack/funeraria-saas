import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const pasta = join(import.meta.dirname, '..');

function criar(nome, conteudo) {
  try {
    // "wx" falha se o arquivo existir: sobrescrever a chave tornaria ilegíveis os dados já cifrados.
    writeFileSync(join(pasta, nome), conteudo, { flag: 'wx', mode: 0o600 });
    console.log(`back/${nome} criado. Abra e preencha PGPASSWORD.`);
  } catch (erro) {
    if (erro.code !== 'EEXIST') throw erro;
    console.log(`back/${nome} já existe e não foi alterado.`);
  }
}

const modelo = readFileSync(join(pasta, '.env.example'), 'utf8').replace(/^#.*configurar -w back[^]*?\n\n/, '');
criar('.env', modelo.replace(/^CHAVE_CIFRA=.*$/m, `CHAVE_CIFRA=${randomBytes(32).toString('base64')}`));

// Separado do .env para a senha do dono nunca entrar no processo da API: o dono ignora o RLS.
criar('.env.migracao', `# Usado só por "npm run migrar -w back".
PGHOST=localhost
PGPORT=5432
PGDATABASE=funeraria
PGUSER=funeraria_dono
# PREENCHA entre as aspas com a senha de funeraria_dono. Se a senha tiver ', troque as aspas por \`.
PGPASSWORD=''
`);
