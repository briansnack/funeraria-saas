export class ErroApi extends Error {
  constructor(status, codigo, mensagem, campos) {
    super(mensagem);
    Object.assign(this, { status, codigo, campos });
  }
}

export const naoEncontrado = () => new ErroApi(404, 'nao_encontrado', 'Registro não encontrado.');
// Uma resposta só para código errado, vencido, já usado ou e-mail sem conta.
export const codigoInvalido = () =>
  new ErroApi(400, 'codigo_invalido', 'Código incorreto ou vencido. Confira o e-mail ou peça outro código.');
export const muitasTentativas = () =>
  new ErroApi(429, 'muitas_tentativas', 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');

// Regras garantidas pelo banco, traduzidas pelo nome da restrição.
const POR_RESTRICAO = {
  usuarios_email_key: () => new ErroApi(409, 'email_em_uso', 'Este e-mail já está em uso.'),
  salas_nome_key: () => new ErroApi(409, 'sala_em_uso', 'Já existe uma sala com este nome.'),
  servicos_nome_key: () => new ErroApi(409, 'servico_em_uso', 'Já existe um serviço com este nome.'),
  velorios_sem_conflito: () => new ErroApi(409, 'conflito_horario', 'A sala já está reservada neste horário.'),
  velorios_atendimento_ativo: () => new ErroApi(400, 'validacao', 'Atendimento cancelado não aceita velório.'),
  velorios_periodo_valido: () =>
    new ErroApi(400, 'validacao', 'Confira os campos.', { fim: 'O fim precisa ser depois do início.' }),
  // Registro de outra empresa cai aqui e recebe a mesma resposta de um que não existe.
  velorios_atendimento_fkey: naoEncontrado,
  velorios_sala_fkey: naoEncontrado,
  atendimentos_servico_fkey: naoEncontrado,
};

function traduzir(erro) {
  if (erro instanceof ErroApi) return erro;
  if (Object.hasOwn(POR_RESTRICAO, erro.constraint ?? '')) return POR_RESTRICAO[erro.constraint]();
  // Erros do Express: JSON malformado, corpo grande demais, URL mal codificada.
  if (erro.status >= 400 && erro.status < 500) return new ErroApi(400, 'validacao', 'Requisição inválida ou grande demais.');
}

// O Express reconhece o tratador de erros pelos quatro parâmetros.
export function tratarErro(erro, req, res, next) {
  if (res.headersSent) return next(erro);
  let resposta = traduzir(erro);
  if (!resposta) {
    // Mensagem e detail do banco podem trazer o valor enviado (CPF, e-mail). Só código e local vão para o log.
    const local = erro.stack?.split('\n').filter((linha) => /^\s+at /.test(linha)).join('\n');
    console.error(`Erro interno em ${req.method} ${req.route?.path ?? ''}: ${erro.name} ${erro.code ?? ''}\n${local}`);
    resposta = new ErroApi(500, 'erro_interno', 'Erro interno. Tente novamente.');
  }
  const { status, codigo, message: mensagem, campos } = resposta;
  res.status(status).json({ erro: { codigo, mensagem, campos } });
}
