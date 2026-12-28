export const STATUS = {
  aberto: 'Aberto',
  em_andamento: 'Em andamento',
  concluido: 'Concluído',
  cancelado: 'Cancelado',
}

export const PAGAMENTO = { pix: 'Pix', cartao: 'Cartão', boleto: 'Boleto' }

// Frases do histórico, na ordem: o que foi feito e, em seguida, o nome do alvo.
const ACOES = {
  'usuario:cadastro': 'criou a conta da funerária',
  'usuario:login': 'entrou no sistema',
  'usuario:logout': 'saiu do sistema',
  'usuario:redefinir_senha': 'redefiniu a própria senha',
  'usuario:criar': 'adicionou à equipe',
  'usuario:desativar': 'desativou o acesso de',
  'usuario:reativar': 'reativou o acesso de',
  'sala:criar': 'cadastrou a sala',
  'atendimento:criar': 'registrou o atendimento de',
  'atendimento:visualizar': 'consultou a ficha de',
  'atendimento:alterar': 'alterou os dados de',
  'documento:entregar': 'marcou como entregue',
  'documento:desmarcar': 'desmarcou a entrega de',
  'documento:enviar': 'enviou o arquivo de',
  'documento:trocar': 'trocou o arquivo de',
  'documento:abrir': 'abriu o arquivo de',
  'velorio:agendar': 'marcou o velório de',
  'velorio:remover': 'removeu o velório de',
  'arquivo:enviar': 'enviou um arquivo para o atendimento de',
  'arquivo:abrir': 'abriu um arquivo do atendimento de',
  'arquivo:excluir': 'excluiu um arquivo do atendimento de',
  'servico:criar': 'criou o serviço',
  'servico:alterar_preco': 'mudou o preço de',
}
const SOBRE_SI = ['cadastro', 'login', 'logout', 'redefinir_senha']

export function descreverAcao({ entidade, acao, alvoNome, documentoNome }) {
  const situacao = STATUS[acao.replace('situacao_', '')]
  return {
    // Ação sem frase ainda aparece, com o nome técnico: histórico não pode esconder nada.
    texto: situacao ? `mudou para “${situacao}” o atendimento de` : ACOES[`${entidade}:${acao}`] ?? `${acao} (${entidade})`,
    documento: documentoNome,
    alvo: SOBRE_SI.includes(acao) ? null : alvoNome,
  }
}

export const digitos = (texto) => (texto ?? '').replace(/\D/g, '')

export const mascaraCpf = (texto) =>
  digitos(texto)
    .slice(0, 11)
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2')

export function mascaraTelefone(texto) {
  // Contatos copiados do celular vêm com +55, que não faz parte dos 10 ou 11 dígitos.
  const d = digitos((texto ?? '').replace(/^\s*\+55/, '')).slice(0, 11)
  if (d.length < 3) return d
  const corte = d.length > 10 ? 7 : 6
  return `(${d.slice(0, 2)}) ${d.slice(2, corte)}${d.length > corte ? `-${d.slice(corte)}` : ''}`
}

// Dinheiro anda em centavos inteiros e só vira texto na tela.
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const reais = (centavos) => (centavos === null ? 'Não definido' : moeda.format(centavos / 100))
export const paraCampoReais = (centavos) => (centavos / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 })
// Aceita "2.500,00", "2500", "2500,5" e "R$ 2.500". Devolve null se não for um valor.
export function lerReais(texto) {
  const limpo = texto.replace(/R\$|\s/g, '')
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(limpo)) return null
  return Math.round(Number(limpo.replaceAll('.', '').replace(',', '.')) * 100)
}

export const tamanho = (bytes) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`

// Data pura (AAAA-MM-DD) não tem fuso: passar por new Date mostraria o dia anterior no Brasil.
export const dataPura = (data) => data.split('-').reverse().join('/')

// Valor de <input type="datetime-local">, sempre na hora local, e a volta para instante ISO.
export function paraLocal(instante) {
  const d = new Date(instante)
  return new Date(d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}
export const paraIso = (local) => (local ? new Date(local).toISOString() : null)
export const diaLocal = (data) => paraLocal(data).slice(0, 10)

const formatador = (opcoes) => {
  const f = new Intl.DateTimeFormat('pt-BR', opcoes)
  return (instante) => f.format(new Date(instante))
}
export const hora = formatador({ hour: '2-digit', minute: '2-digit' })
export const dia = formatador({ day: '2-digit', month: '2-digit', year: 'numeric' })
export const diaCurto = formatador({ day: 'numeric', month: 'short' })
export const mesLongo = formatador({ month: 'long', year: 'numeric' })
export const semanaLonga = formatador({ weekday: 'long' })
const semanaCurta = formatador({ weekday: 'short' })

export const diaHora = (instante) => `${semanaCurta(instante)} ${dia(instante)}, ${hora(instante)}`
export const periodo = (inicio, fim) =>
  `${diaHora(inicio)} até ${diaLocal(inicio) === diaLocal(fim) ? hora(fim) : diaHora(fim)}`

// Soma pelo calendário, não por 24 horas, para não errar em mudança de horário de verão.
export const somarDias = (data, n) => new Date(data.getFullYear(), data.getMonth(), data.getDate() + n)
export const segundaFeira = (data) => somarDias(data, -((data.getDay() + 6) % 7))

// Dia escolhido no campo de data (AAAA-MM-DD) vira o instante em que ele começa, no fuso de quem usa.
// Ano ainda pela metade (0002, enquanto se digita) não conta como data.
export function inicioDoDia(texto, mais = 0) {
  const data = new Date(`${texto}T00:00`)
  return data.getFullYear() >= 1900 && data.getFullYear() < 2200 ? somarDias(data, mais).toISOString() : ''
}

// Velório costuma atravessar a madrugada: ele aparece em cada dia que ocupa,
// e a ponta que cai em outro dia leva o dia da semana junto.
export function trechoNoDia({ inicio, fim }, data) {
  const seguinte = somarDias(data, 1)
  const [i, f] = [new Date(inicio), new Date(fim)]
  if (i >= seguinte || f <= data) return null
  const de = i < data ? `desde ${semanaCurta(i)} ${hora(i)}` : hora(i)
  const ate = f > seguinte ? `${semanaCurta(f)} ${hora(f)}` : hora(f)
  return `${de} até ${ate}`
}
