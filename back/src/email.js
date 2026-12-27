import nodemailer from 'nodemailer';

// Gmail com senha de app: a senha comum da conta não funciona aqui, nem deve ser usada.
export function criarCarteiro({ email, producao }) {
  if (!email) {
    // lerConfig exige o e-mail em produção; a conferência repetida impede que um código vá parar no log do servidor.
    if (producao) throw new Error('E-mail não configurado.');
    return async ({ codigo }) =>
      console.log(`[desenvolvimento] E-mail não configurado no back/.env. Código de recuperação: ${codigo}`);
  }
  const transporte = nodemailer.createTransport({
    host: 'smtp.gmail.com', port: 465, secure: true,
    auth: { user: email.usuario, pass: email.senha },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000,
  });
  return ({ para, nome, codigo }) => transporte.sendMail({
    from: { name: 'Sistema da funerária', address: email.usuario },
    to: { name: nome, address: para },
    subject: 'Código para redefinir sua senha',
    text: `Olá, ${nome}.

Seu código para redefinir a senha é: ${codigo}

Ele vale por 15 minutos e só pode ser usado uma vez. Não passe este código a ninguém.
Se não foi você quem pediu, ignore este e-mail: sua senha continua a mesma.`,
  });
}
