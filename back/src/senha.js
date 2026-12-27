import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { muitasTentativas } from './erros.js';

const calcular = promisify(scrypt);
const N = 2 ** 17, R = 8, P = 1, TAMANHO = 32;

// Cada cálculo ocupa 128 MB. Sem este teto, uma rajada de logins esgotaria a memória do servidor.
const SIMULTANEOS = 2, FILA_MAXIMA = 20;
let ativos = 0;
const fila = [];

async function derivar(senha, sal, n, r, p) {
  if (ativos < SIMULTANEOS) ativos++;
  else if (fila.length >= FILA_MAXIMA) throw muitasTentativas();
  else await new Promise((liberar) => fila.push(liberar));
  try {
    return await calcular(senha, sal, TAMANHO, { N: n, r, p, maxmem: 256 * n * r });
  } finally {
    // Quem sai passa a própria vaga ao próximo da fila.
    if (fila.length) fila.shift()();
    else ativos--;
  }
}

// Os parâmetros ficam no hash: aumentar o custo no futuro não invalida as senhas atuais.
const montar = (sal, hash) => ['scrypt', N, R, P, sal.toString('base64url'), hash.toString('base64url')].join('$');

export async function gerarHash(senha) {
  const sal = randomBytes(16);
  return montar(sal, await derivar(senha, sal, N, R, P));
}

const HASH_FICTICIO = montar(randomBytes(16), randomBytes(TAMANHO));

// Sem conta, faz o mesmo cálculo: responder mais rápido revelaria que o e-mail não existe.
export async function conferirSenha(senha, hashGuardado) {
  const [, n, r, p, sal, hash] = (hashGuardado ?? HASH_FICTICIO).split('$');
  const calculado = await derivar(senha, Buffer.from(sal, 'base64url'), Number(n), Number(r), Number(p));
  return timingSafeEqual(calculado, Buffer.from(hash, 'base64url')) && Boolean(hashGuardado);
}
