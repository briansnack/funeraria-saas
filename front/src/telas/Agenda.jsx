import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'
import { api } from '../api.js'
import { Alerta, Campo, Carregando, Falha } from '../componentes.jsx'
import { diaCurto, diaLocal, segundaFeira, semanaLonga, somarDias, trechoNoDia } from '../formato.js'
import { useBusca, useEnvio, useSessao } from '../ganchos.js'

export default function Agenda() {
  const dono = useSessao().usuario.papel === 'dono'
  const [parametros] = useSearchParams()
  const pedida = new Date(`${parametros.get('semana')}T00:00`)
  const inicio = segundaFeira(isNaN(pedida) ? new Date() : pedida)
  const fim = somarDias(inicio, 7)
  const { dados, erro, recarregar } = useBusca(
    `/agenda?${new URLSearchParams({ inicio: inicio.toISOString(), fim: fim.toISOString() })}`,
  )
  const semana = (n) => `?semana=${diaLocal(somarDias(inicio, n))}`

  return (
    <>
      <title>Agenda de velórios</title>
      <div className="cabecalho">
        <h1>Agenda de velórios</h1>
        <nav className="semanas" aria-label="Semanas">
          <Link className="botao" to={semana(-7)}>Anterior</Link>
          <Link className="botao" to="/agenda">Esta semana</Link>
          <Link className="botao" to={semana(7)}>Próxima</Link>
        </nav>
      </div>
      <p className="intervalo" aria-live="polite">
        {diaCurto(inicio)} a {diaCurto(somarDias(inicio, 6))} de {somarDias(inicio, 6).getFullYear()}
      </p>
      {!dono && <p className="dica">Aqui aparecem os velórios dos seus atendimentos. Ao marcar um novo, o sistema confere se a sala está livre.</p>}
      {erro ? <Falha erro={erro} aoTentar={recarregar} />
        : !dados ? <Carregando />
        : (
          <>
            {dados.length === 0 && <p className="vazio">Nenhum velório nesta semana.</p>}
            <ol className="agenda">
              {Array.from({ length: 7 }, (_, n) => <Dia key={n} data={somarDias(inicio, n)} itens={dados} />)}
            </ol>
          </>
        )}
      <Salas />
    </>
  )
}

function Dia({ data, itens }) {
  const porSala = Map.groupBy(
    itens.map((i) => ({ ...i, trecho: trechoNoDia(i, data) })).filter((i) => i.trecho),
    (i) => i.salaNome,
  )
  const hoje = diaLocal(data) === diaLocal(new Date())
  return (
    <li className={hoje ? 'hoje' : undefined}>
      <h2>
        {semanaLonga(data)} <span>{diaCurto(data)}{hoje && ', hoje'}</span>
      </h2>
      {porSala.size === 0 ? <p className="fraco">Sem velórios</p> : (
        <div>
          {[...porSala].sort(([a], [b]) => a.localeCompare(b, 'pt-BR', { numeric: true })).map(([sala, velorios]) => (
            <section key={sala}>
              <h3>{sala}</h3>
              <ul>
                {velorios.map((v) => (
                  <li key={v.id}>
                    <span className="trecho">{v.trecho}</span>
                    <Link to={`/atendimentos/${v.atendimentoId}`}>{v.falecidoNome}</Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </li>
  )
}

function Salas() {
  const { hash } = useLocation()
  const { dados, erro, recarregar, mudar } = useBusca('/salas')
  const [aviso, setAviso] = useState('')
  const envio = useEnvio()
  const secao = useRef(null)
  const pronto = Boolean(dados)

  // Quem veio do atendimento para cadastrar uma sala cai direto no campo.
  useEffect(() => {
    if (pronto && hash === '#salas') secao.current.querySelector('input').focus()
  }, [pronto, hash])

  function cadastrar(e) {
    e.preventDefault()
    const formulario = e.currentTarget
    const nome = new FormData(formulario).get('nome').trim()
    setAviso('')
    envio.enviar(async () => {
      const sala = await api('/salas', { metodo: 'POST', corpo: { nome } })
      mudar((salas) => [...salas, sala])
      formulario.reset()
      setAviso(`${sala.nome} cadastrada.`)
    })
  }

  return (
    <section className="salas" id="salas" ref={secao}>
      <h2>Salas</h2>
      {erro ? <Falha erro={erro} aoTentar={recarregar} />
        : !dados ? <Carregando />
        : (
          <>
            {dados.length === 0 ? <p className="fraco">Nenhuma sala cadastrada.</p>
              : <ul>{dados.map((s) => <li key={s.id}>{s.nome}</li>)}</ul>}
            <form onSubmit={cadastrar} ref={envio.form}>
              <Campo rotulo="Nome da nova sala" name="nome" required autoComplete="off" erro={envio.erro?.campos.nome} />
              <button className="botao" disabled={envio.enviando}>{envio.enviando ? 'Cadastrando…' : 'Cadastrar sala'}</button>
            </form>
            <Alerta erro={envio.erro} />
            <p className="aviso" role="status">{aviso}</p>
          </>
        )}
    </section>
  )
}
