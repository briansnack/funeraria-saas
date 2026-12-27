// Lê e confere a configuração. As mensagens citam só o nome da variável, nunca o valor.
export function lerConfig(env) {
  const erros = [];
  const inteiro = (nome, padrao, maximo) => {
    const valor = env[nome] || String(padrao);
    if (!/^\d+$/.test(valor) || Number(valor) > maximo) erros.push(`${nome}: número inválido`);
    return Number(valor);
  };

  // Produção é o padrão: esquecer NODE_ENV no servidor não pode desligar proteções.
  const producao = env.NODE_ENV !== 'development';

  const origemFront = env.ORIGEM_FRONT || (producao ? '' : 'http://localhost:5173');
  if (!URL.canParse(origemFront) || new URL(origemFront).origin !== origemFront) {
    erros.push('ORIGEM_FRONT: informe só esquema, domínio e porta, sem barra no fim');
  } else if (producao && !origemFront.startsWith('https://')) {
    erros.push('ORIGEM_FRONT: produção exige https');
  }

  const chaveCifra = Buffer.from(env.CHAVE_CIFRA ?? '', 'base64');
  // Comparar com o texto original recusa caracteres que o decodificador ignoraria em silêncio.
  if (chaveCifra.length !== 32 || chaveCifra.toString('base64') !== env.CHAVE_CIFRA) {
    erros.push('CHAVE_CIFRA: precisa ter 32 bytes em base64');
  }

  for (const nome of ['PGDATABASE', 'PGUSER', 'PGPASSWORD']) {
    if (!env[nome]) erros.push(`${nome}: não preenchida`);
  }

  // Senha de app do Gmail. O Google a mostra em blocos separados por espaço, que não fazem parte dela.
  const email = env.EMAIL_USUARIO || env.EMAIL_SENHA
    ? { usuario: env.EMAIL_USUARIO, senha: env.EMAIL_SENHA?.replace(/\s/g, '') } : null;
  if (email ? !email.usuario || !email.senha : producao) {
    erros.push('EMAIL_USUARIO e EMAIL_SENHA: preencha as duas (obrigatórias em produção)');
  }

  const config = {
    email,
    producao,
    origemFront,
    chaveCifra,
    host: env.HOST || '127.0.0.1',
    porta: inteiro('PORTA', 3333, 65535),
    proxiesConfiaveis: inteiro('PROXIES_CONFIAVEIS', 0, 10),
  };
  if (erros.length) {
    throw new Error(`Configuração inválida (veja back/.env; crie com "npm run configurar -w back"):\n- ${erros.join('\n- ')}`);
  }
  return config;
}
