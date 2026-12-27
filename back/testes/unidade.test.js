import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { criarCifra } from '../src/cifra.js';
import { lerConfig } from '../src/config.js';
import { conferirSenha, gerarHash } from '../src/senha.js';
import { esquemas } from '../src/validacao.js';

const base = {
  CHAVE_CIFRA: randomBytes(32).toString('base64'), PGDATABASE: 'x', PGUSER: 'x', PGPASSWORD: 'segredo-do-banco',
};

test('configuração: produção é o padrão e exige origem https', () => {
  assert.throws(() => lerConfig(base), /ORIGEM_FRONT/);
  assert.throws(() => lerConfig({ ...base, ORIGEM_FRONT: 'http://exemplo.test' }), /https/);
  assert.throws(() => lerConfig({ ...base, ORIGEM_FRONT: 'https://exemplo.test/' }), /ORIGEM_FRONT/);
  assert.throws(() => lerConfig({ ...base, ORIGEM_FRONT: 'https://exemplo.test' }), /EMAIL_USUARIO/);
  const email = { EMAIL_USUARIO: 'x@exemplo.test', EMAIL_SENHA: 'abcd efgh' };
  assert.throws(() => lerConfig({ ...base, NODE_ENV: 'development', EMAIL_USUARIO: 'x@exemplo.test' }), /EMAIL_SENHA/);
  const config = lerConfig({ ...base, ...email, ORIGEM_FRONT: 'https://exemplo.test' });
  assert.equal(config.email.senha, 'abcdefgh');
  assert.equal(config.producao, true);
  assert.equal(config.proxiesConfiaveis, 0);
  assert.equal(config.host, '127.0.0.1');
});

test('configuração: recusa chave ausente ou inválida sem mostrar valores', () => {
  for (const chave of [undefined, '', 'curta', randomBytes(16).toString('base64'), `${base.CHAVE_CIFRA}!`]) {
    assert.throws(() => lerConfig({ ...base, NODE_ENV: 'development', CHAVE_CIFRA: chave }), (erro) =>
      /CHAVE_CIFRA/.test(erro.message) && !erro.message.includes('segredo-do-banco') && !(chave && erro.message.includes(chave)));
  }
  assert.throws(() => lerConfig({ ...base, NODE_ENV: 'development', PGPASSWORD: '' }), /PGPASSWORD/);
  assert.throws(() => lerConfig({ ...base, NODE_ENV: 'development', PROXIES_CONFIAVEIS: 'true' }), /PROXIES/);
});

test('cifra: IV novo a cada valor; adulteração, outro contexto e outra chave falham', () => {
  const cifra = criarCifra(randomBytes(32));
  const contexto = { funerariaId: 'f1', id: 'a1', campo: 'falecidoCpf' };
  const valor = cifra.cifrar('52998224725', contexto);
  assert.match(valor, /^v1\./);
  assert.notEqual(valor, cifra.cifrar('52998224725', contexto));
  assert.equal(cifra.decifrar(valor, contexto), '52998224725');

  for (const troca of [{ funerariaId: 'f2' }, { id: 'a2' }, { campo: 'responsavelCpf' }]) {
    assert.throws(() => cifra.decifrar(valor, { ...contexto, ...troca }));
  }
  const partes = valor.split('.');
  for (const i of [1, 2, 3]) {
    const bytes = Buffer.from(partes[i], 'base64url');
    bytes[0] ^= 1;
    assert.throws(() => cifra.decifrar(partes.with(i, bytes.toString('base64url')).join('.'), contexto));
  }
  const etiquetaCurta = Buffer.from(partes[2], 'base64url').subarray(0, 4).toString('base64url');
  assert.throws(() => cifra.decifrar(partes.with(2, etiquetaCurta).join('.'), contexto));
  assert.throws(() => criarCifra(randomBytes(32)).decifrar(valor, contexto));
});

test('senha: sal aleatório, parâmetros no hash e fila com teto', async () => {
  const [a, b] = await Promise.all([gerarHash('senha-ficticia-123'), gerarHash('senha-ficticia-123')]);
  assert.match(a, /^scrypt\$131072\$8\$1\$/);
  assert.notEqual(a, b);
  assert.equal(await conferirSenha('senha-ficticia-123', a), true);
  assert.equal(await conferirSenha('senha-ficticia-124', a), false);
  assert.equal(await conferirSenha('senha-ficticia-123', undefined), false);

  // 2 em cálculo e 20 na fila; o restante é recusado na hora. Depois a fila esvazia por completo.
  const resultados = await Promise.allSettled(Array.from({ length: 25 }, () => conferirSenha('x', a)));
  assert.equal(resultados.filter((r) => r.reason?.codigo === 'muitas_tentativas').length, 3);
  assert.equal(await conferirSenha('senha-ficticia-123', a), true);
});

test('senha nova: oito caracteres quaisquer bastam', () => {
  const { senha } = esquemas.cadastro.shape;
  assert.ok(senha.safeParse('abcdefgh').success);
  assert.ok(!senha.safeParse('abcdefg').success);
});
