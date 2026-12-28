import { z } from 'zod';
import { ErroApi } from './erros.js';

// Mensagens próprias, porque o front mostra "campos" ao usuário.
z.config({
  customError: (problema) => {
    if (problema.code === 'invalid_type' && problema.input === undefined) return 'Campo obrigatório.';
    if (problema.code === 'too_small') return problema.minimum > 1 ? `Mínimo de ${problema.minimum} caracteres.` : 'Campo obrigatório.';
    if (problema.code === 'too_big') return `Máximo de ${problema.maximum} caracteres.`;
    return 'Valor inválido.';
  },
});

// O PostgreSQL não aceita o caractere nulo em texto; barrado aqui, não vira erro 500.
const texto = (maximo) => z.string().trim().min(1).max(maximo).refine((valor) => !valor.includes('\0'));
const opcional = (esquema) => esquema.nullable().default(null);

function cpfValido(cpf) {
  // Números repetidos (111.111.111-11) passam na conta, mas não existem.
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  return [9, 10].every((posicao) => {
    let soma = 0;
    for (let i = 0; i < posicao; i++) soma += cpf[i] * (posicao + 1 - i);
    return ((soma * 10) % 11) % 10 === Number(cpf[posicao]);
  });
}
const cpf = z.string().refine(cpfValido, 'CPF inválido.');

// A faixa de anos evita datas que o banco recusa (ano 0) e erros grosseiros de digitação.
const naFaixa = (data) => data >= '1900' && data < '2200';
const dia = z.iso.date('Data inválida.').refine(naFaixa, 'Data inválida.');
const instante = z.iso.datetime({ offset: true, error: 'Data e hora inválidas.' })
  .transform((valor) => new Date(valor).toISOString())
  .refine(naFaixa, 'Data e hora inválidas.');

const email = z.string().trim().toLowerCase().max(254).pipe(z.email('E-mail inválido.'));
const senhaNova = z.string().min(8).max(128);
const status = z.enum(['aberto', 'em_andamento', 'concluido', 'cancelado']);

const formaPagamento = z.enum(['pix', 'cartao', 'boleto'], { error: 'Escolha a forma de pagamento.' });
const velorio = z.strictObject({ salaId: z.uuid(), inicio: instante, fim: instante });
const valorCentavos = z.number().int().min(0, 'Valor inválido.').max(100_000_000, 'Valor alto demais.');

const dadosAtendimento = z.strictObject({
  falecidoNome: texto(200),
  falecidoCpf: opcional(cpf),
  dataObito: dia,
  responsavelNome: texto(200),
  responsavelCpf: cpf,
  responsavelTelefone: z.string().regex(/^\d{10,11}$/, 'Telefone inválido.'),
  localSepultamento: opcional(texto(200)),
  sepultamentoEm: opcional(instante),
  observacoes: opcional(texto(5000)),
  servicoId: z.uuid('Escolha o serviço.'),
  formaPagamento,
});

export const esquemas = {
  cadastro: z.strictObject({ nomeFuneraria: texto(200), nome: texto(200), email, senha: senhaNova }),
  // Sem a regra de senha nova: a exigência do cadastro não deve virar pista no login.
  login: z.strictObject({ email, senha: z.string().min(1).max(128) }),
  recuperar: z.strictObject({ email }),
  redefinir: z.strictObject({ email, codigo: z.string().trim().regex(/^\d{6}$/, 'O código tem 6 números.'), senha: senhaNova }),
  usuario: z.strictObject({ nome: texto(200), email, senha: senhaNova }),
  acessoUsuario: z.strictObject({ ativo: z.boolean() }),
  filtroHistorico: z.strictObject({ usuarioId: z.uuid().optional(), antes: z.uuid().optional() }),
  sala: z.strictObject({ nome: texto(100) }),
  // O velório é marcado junto com o registro: ou os dois são gravados, ou nenhum.
  novoAtendimento: dadosAtendimento.extend({ velorio }),
  // Atendimento antigo pode não ter serviço nem pagamento; nulo mantém o que está gravado.
  alteracaoAtendimento: dadosAtendimento.extend({
    status, servicoId: opcional(z.uuid('Escolha o serviço.')), formaPagamento: opcional(formaPagamento),
  }),
  // inicio e fim filtram a data do registro; o fim não entra no intervalo.
  filtroAtendimentos: z.strictObject({
    status: status.optional(), usuarioId: z.uuid().optional(), inicio: instante.optional(), fim: instante.optional(),
  }),
  velorio,
  disponibilidade: z.strictObject({ inicio: instante, fim: instante, atendimentoId: z.uuid().optional() })
    .refine(({ inicio, fim }) => fim > inicio, { path: ['fim'], error: 'O fim precisa ser depois do início.' }),
  servico: z.strictObject({ nome: texto(100), valorCentavos }),
  precoServico: z.strictObject({ valorCentavos }),
  filtroValores: z.strictObject({
    usuarioId: z.uuid().optional(),
    servicoId: z.uuid().optional(),
    formaPagamento: z.enum([...formaPagamento.options, 'indefinido']).optional(),
    inicio: instante.optional(),
    fim: instante.optional(),
  }),
  arquivo: z.instanceof(Buffer, { error: 'Escolha um arquivo.' }),
  id: z.strictObject({ id: z.uuid() }),
  idDocumento: z.strictObject({ id: z.uuid(), documentoId: z.uuid() }),
  periodo: z.strictObject({ inicio: instante, fim: instante }).refine(({ inicio, fim }) => {
    const dias = (new Date(fim) - new Date(inicio)) / 86_400_000;
    return dias > 0 && dias <= 62;
  }, { path: ['fim'], error: 'O período precisa ter até 62 dias, com fim depois do início.' }),
};

const vazio = z.strictObject({});

// Confere sempre as três entradas: a parte que a rota não declara precisa vir vazia.
export function validar(req, { params = vazio, query = vazio, body = vazio }) {
  const resultado = z.object({ params, query, body })
    .safeParse({ params: req.params, query: req.query, body: req.body ?? {} });
  if (resultado.success) return resultado.data;

  const campos = Object.fromEntries(resultado.error.issues.flatMap((problema) =>
    problema.code === 'unrecognized_keys'
      ? problema.keys.map((chave) => [chave, 'Campo desconhecido.'])
      : [[problema.path.slice(1).join('.') || 'corpo', problema.message]]));
  throw new ErroApi(400, 'validacao', 'Confira os campos.', campos);
}
