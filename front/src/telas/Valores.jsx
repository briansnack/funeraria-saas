import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { api } from '../api.js'
import { Alerta, Campo, Carregando, Falha } from '../componentes.jsx'
import { PAGAMENTO, dia, diaLocal, lerReais, mesLongo, paraCampoReais, reais, somarDias } from '../formato.js'
import { useBusca, useEnvio } from '../ganchos.js'
import Pizza from './Pizza.jsx'

// Os últimos 24 meses, do atual para trás, no formato AAAA-MM.
const MESES = Array.from({ length: 24 }, (_, n) => {
  const hoje = new Date()
  const data = new Date(hoje.getFullYear(), hoje.getMonth() - n, 1)
  return [diaLocal(data).slice(0, 7), mesLongo(data)]
})

// Dia ou mês escolhido vira o intervalo de instantes, no fuso de quem está usando.
function intervalo({ dia: umDia, mes }) {
  const inicio = new Date(`${umDia || `${mes}-01`}T00:00`)
  if (isNaN(inicio)) return {}
  const fim = umDia ? somarDias(inicio, 1) : new Date(inicio.getFullYear(), inicio.getMonth() + 1, 1)
  return { inicio: inicio.toISOString(), fim: fim.toISOString() }
}

export default function Valores() {
  const [parametros, setParametros] = useSearchParams()
  const f = Object.fromEntries(['servico', 'pagamento', 'funcionario', 'dia', 'mes'].map((nome) => [nome, parametros.get(nome) ?? '']))
  const servicos = useBusca('/servicos')
  const equipe = useBusca('/usuarios')
  const consulta = Object.entries({ servicoId: f.servico, formaPagamento: f.pagamento, usuarioId: f.funcionario, ...intervalo(f) }).filter(([, valor]) => valor)
  const { dados, erro, recarregar } = useBusca(`/valores?${new URLSearchParams(consulta)}`)

  // A tabela de preços é da visão geral: com qualquer filtro, a tela mostra só o resultado.
  const filtrado = Object.values(f).some(Boolean)

  // Dia e mês são alternativas: escolher um limpa o outro.
  function filtrar(nome, valor) {
    const novo = { ...f, ...(nome === 'dia' && { mes: '' }), ...(nome === 'mes' && { dia: '' }), [nome]: valor }
    // replace: a setinha de voltar sai da tela, em vez de desfazer filtro por filtro.
    setParametros(Object.entries(novo).filter(([, v]) => v), { replace: true })
  }
  const campo = (nome) => ({ value: f[nome], onChange: (e) => filtrar(nome, e.target.value) })

  return (
    <>
      <title>Valores</title>
      <div className="cabecalho">
        <h1>Valores</h1>
        {!filtrado && <a className="botao" href="#precos">Mudar preços padrão</a>}
      </div>
      <div className="filtros-valores" role="group" aria-label="Filtros">
        <label className="filtro">Categoria
          <select {...campo('servico')}>
            <option value="">Todas</option>
            {servicos.dados?.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        </label>
        <label className="filtro">Dia<input type="date" {...campo('dia')} /></label>
        <label className="filtro">Mês
          <select {...campo('mes')}>
            <option value="">Todos</option>
            {MESES.map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
          </select>
        </label>
        <label className="filtro">Pagamento
          <select {...campo('pagamento')}>
            <option value="">Todos</option>
            {Object.entries(PAGAMENTO).map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
            <option value="indefinido">A definir</option>
          </select>
        </label>
        <label className="filtro">Funcionário
          <select {...campo('funcionario')}>
            <option value="">Todos</option>
            {equipe.dados?.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
          </select>
        </label>
        {filtrado && (
          <button type="button" className="botao" onClick={() => setParametros({}, { replace: true })}>Limpar filtros</button>
        )}
      </div>
      {erro ? <Falha erro={erro} aoTentar={recarregar} /> : !dados ? <Carregando /> : <Resultado dados={dados} servicos={servicos.dados} equipe={equipe.dados} f={f} filtrar={filtrar} />}
      {!filtrado && <Precos {...servicos} />}
    </>
  )
}

const somar = (grupos, campo) => grupos.reduce((soma, g) => soma + g[campo], 0)

// Cada forma de pagamento tem sempre a mesma cor, qualquer que seja o filtro.
const porPagamento = (grupos) =>
  [...Object.entries(PAGAMENTO), [null, 'A definir']].map(([forma, nome], n) => ({
    nome,
    filtro: forma ?? 'indefinido',
    cor: forma ? `var(--serie-${n + 1})` : 'var(--serie-outros)',
    valor: somar(grupos.filter((g) => g.formaPagamento === forma), 'valorCentavos'),
  }))

// Uma fatia por serviço ou por funcionário, com a cor definida pela posição na lista completa.
// São seis cores que não se confundem, inclusive para daltônicos; o que passar disso vai para "Outros".
const CORES = 6
function porLista(grupos, chave, lista, campo) {
  const comCor = lista.slice(0, CORES)
  return [
    ...comCor.map(({ id, nome }, n) => ({
      nome, filtro: id, cor: `var(--serie-${n + 1})`, valor: somar(grupos.filter((g) => g[chave] === id), campo),
    })),
    // Junta vários, então não corresponde a um filtro e não é clicável.
    { nome: 'Outros', cor: 'var(--serie-outros)', valor: somar(grupos.filter((g) => !comCor.some((x) => x.id === g[chave])), campo) },
  ]
}

function Resultado({ dados, servicos, equipe, f, filtrar }) {
  // Clicar no que já está escolhido desfaz a escolha.
  const alternar = (nome) => (valor) => filtrar(nome, f[nome] === valor ? '' : valor)

  return (
    <>
      <p className="total" role="status">
        <strong>{reais(dados.totalCentavos)}</strong>
        <span className="fraco">em {dados.quantidade} {dados.quantidade === 1 ? 'atendimento' : 'atendimentos'}, sem contar os cancelados</span>
      </p>
      {dados.quantidade > 0 && servicos && equipe && (
        <div className="graficos">
          <Pizza titulo="Valor por forma de pagamento" fatias={porPagamento(dados.grupos)} mostrar={reais}
            escolhida={f.pagamento} aoEscolher={alternar('pagamento')} />
          <Pizza titulo="Atendimentos por serviço" fatias={porLista(dados.grupos, 'servicoId', servicos, 'quantidade')} mostrar={(n) => `${n} ${n === 1 ? 'atendimento' : 'atendimentos'}`}
            escolhida={f.servico} aoEscolher={alternar('servico')} />
          <Pizza titulo="Valor por funcionário" fatias={porLista(dados.grupos, 'usuarioId', equipe, 'valorCentavos')} mostrar={reais}
            escolhida={f.funcionario} aoEscolher={alternar('funcionario')} />
        </div>
      )}
      {dados.itens.length === 0 ? <p className="vazio">Nenhum atendimento com esses filtros.</p> : (
        <table className="lista">
          <thead>
            <tr>
              <th scope="col">Atendimento</th>
              <th scope="col">Registrado</th>
              <th scope="col">Funcionário</th>
              <th scope="col">Categoria</th>
              <th scope="col">Pagamento</th>
              <th scope="col" className="valor">Valor</th>
            </tr>
          </thead>
          <tbody>
            {dados.itens.map((i) => (
              <tr key={i.id}>
                <th scope="row"><Link to={`/atendimentos/${i.id}`}>{i.falecidoNome}</Link></th>
                <td data-rotulo="Registrado">{dia(i.criadoEm)}</td>
                <td data-rotulo="Funcionário">{i.criadoPorNome}</td>
                <td data-rotulo="Categoria">{i.servicoNome ?? 'Não definida'}</td>
                <td data-rotulo="Pagamento">{PAGAMENTO[i.formaPagamento] ?? 'A definir'}</td>
                <td data-rotulo="Valor" className="valor">{reais(i.valorCentavos)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {dados.quantidade > dados.itens.length && (
        <p className="dica">A lista mostra os {dados.itens.length} mais recentes; o total soma todos os {dados.quantidade}.</p>
      )}
    </>
  )
}

const VALOR_INVALIDO = 'Use o formato 2.500,00.'

function Precos({ dados, erro, recarregar, mudar }) {
  const [aviso, setAviso] = useState('')
  const [valorErrado, setValorErrado] = useState(false)
  const { enviando, erro: erroNovo, enviar, form } = useEnvio()

  function criar(e) {
    e.preventDefault()
    const campos = new FormData(e.currentTarget)
    const valorCentavos = lerReais(campos.get('valor'))
    setAviso('')
    setValorErrado(valorCentavos === null)
    if (valorCentavos === null) return
    enviar(async () => {
      const novo = await api('/servicos', { metodo: 'POST', corpo: { nome: campos.get('nome'), valorCentavos } })
      mudar((lista) => [...lista, novo])
      form.current.reset()
      setAviso(`${novo.nome} criado.`)
    })
  }

  return (
    <section className="salas precos" id="precos">
      <h2>Preço padrão de cada serviço</h2>
      <p className="dica">Vale para os próximos atendimentos. Os já registrados continuam com o valor do dia em que foram feitos.</p>
      {erro ? <Falha erro={erro} aoTentar={recarregar} /> : !dados ? <Carregando /> : (
        <>
          <ul>
            {dados.map((s) => (
              <Preco key={s.id} s={s} avisar={setAviso} aoSalvar={(novo) => mudar((lista) => lista.map((x) => (x.id === novo.id ? novo : x)))} />
            ))}
          </ul>
          <form onSubmit={criar} ref={form}>
            <Campo rotulo="Novo serviço" name="nome" required maxLength={100} autoComplete="off" erro={erroNovo?.campos.nome} />
            <Campo rotulo="Valor (R$)" name="valor" required inputMode="decimal" placeholder="0,00" autoComplete="off"
              erro={valorErrado ? VALOR_INVALIDO : erroNovo?.campos.valorCentavos} />
            <button className="botao" disabled={enviando}>Adicionar</button>
          </form>
          <Alerta erro={erroNovo} />
          <p className="aviso" role="status">{aviso}</p>
        </>
      )}
    </section>
  )
}

function Preco({ s, aoSalvar, avisar }) {
  const atual = paraCampoReais(s.valorCentavos)
  const [valor, setValor] = useState(atual)
  const [errado, setErrado] = useState(false)
  const { enviando, erro, enviar } = useEnvio()

  function salvar(e) {
    e.preventDefault()
    const valorCentavos = lerReais(valor)
    avisar('')
    setErrado(valorCentavos === null)
    if (valorCentavos === null) return
    enviar(async () => {
      const novo = await api(`/servicos/${s.id}`, { metodo: 'PATCH', corpo: { valorCentavos } })
      aoSalvar(novo)
      setValor(paraCampoReais(novo.valorCentavos))
      avisar(`${novo.nome} agora custa ${reais(novo.valorCentavos)}.`)
    })
  }

  return (
    <li>
      <form onSubmit={salvar}>
        <strong>{s.nome}</strong>
        <Campo rotulo={`Preço de ${s.nome} em reais`} inputMode="decimal" required autoComplete="off" value={valor}
          onChange={(e) => setValor(e.target.value)} erro={errado ? VALOR_INVALIDO : erro?.campos.valorCentavos} />
        <button className="botao" disabled={enviando || valor === atual} aria-label={`Salvar preço de ${s.nome}`}>Salvar</button>
      </form>
      <Alerta erro={erro} />
    </li>
  )
}
