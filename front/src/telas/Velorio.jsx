import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api.js'
import { Alerta, Campo, Carregando, Confirmacao, Falha } from '../componentes.jsx'
import { diaHora, paraIso, paraLocal, periodo } from '../formato.js'
import { useBusca, useEnvio } from '../ganchos.js'

export default function Velorio({ a, mudar, avisar }) {
  // null: ainda não abriu. Ao fechar o formulário vira false e o botão recebe o foco de volta.
  const [editando, setEditando] = useState(null)
  const [removendo, setRemovendo] = useState(false)
  const { enviando, erro, enviar } = useEnvio()
  const v = a.velorio

  const remover = () =>
    enviar(async () => {
      await api(`/atendimentos/${a.id}/velorio`, { metodo: 'DELETE' })
      mudar((atual) => ({ ...atual, velorio: null }))
      avisar('Velório removido da agenda.')
    })

  function aoSalvar(velorio) {
    mudar((atual) => ({ ...atual, velorio }))
    setEditando(false)
    avisar('Velório marcado na agenda.')
  }

  return (
    <section>
      <h2>Velório</h2>
      <Alerta erro={erro} />
      {a.status === 'cancelado' ? <p className="fraco">Atendimento cancelado não recebe velório.</p>
        : editando ? <Marcacao a={a} aoSalvar={aoSalvar} aoFechar={() => setEditando(false)} />
        : (
          <>
            {v ? (
              <dl>
                <div><dt>Sala</dt><dd>{v.salaNome}</dd></div>
                <div><dt>Início</dt><dd>{diaHora(v.inicio)}</dd></div>
                <div><dt>Fim</dt><dd>{diaHora(v.fim)}</dd></div>
              </dl>
            ) : <p className="fraco">Nenhum velório marcado.</p>}
            <div className="acoes">
              <button type="button" className="botao" autoFocus={editando === false} onClick={() => { avisar(''); setEditando(true) }}>
                {v ? 'Alterar velório' : 'Marcar velório'}
              </button>
              {v && <button type="button" className="botao perigo" disabled={enviando} onClick={() => setRemovendo(true)}>Remover</button>}
            </div>
          </>
        )}
      {removendo && v && (
        <Confirmacao titulo="Remover o velório da agenda?" acao="Remover velório" aoFechar={() => setRemovendo(false)} aoConfirmar={remover}>
          <p>{v.salaNome}, {periodo(v.inicio, v.fim)}. O horário ficará livre para outro atendimento.</p>
        </Confirmacao>
      )}
    </section>
  )
}

function Marcacao({ a, aoSalvar, aoFechar }) {
  const salas = useBusca('/salas')
  const { enviando, erro, enviar, form } = useEnvio()
  const [inicio, setInicio] = useState(a.velorio ? paraLocal(a.velorio.inicio) : '')
  const [ocupantes, setOcupantes] = useState([])

  function salvar(e) {
    e.preventDefault()
    const dados = new FormData(e.currentTarget)
    const corpo = { salaId: dados.get('salaId'), inicio: paraIso(inicio), fim: paraIso(dados.get('fim')) }
    enviar(async () => {
      setOcupantes([])
      try {
        aoSalvar(await api(`/atendimentos/${a.id}/velorio`, { metodo: 'PUT', corpo }))
      } catch (falha) {
        if (falha.codigo === 'conflito_horario') {
          // Mostra quem ocupa a sala, para a pessoa escolher outro horário sem abrir a agenda.
          const agenda = await api(`/agenda?${new URLSearchParams({ inicio: corpo.inicio, fim: corpo.fim })}`).catch(() => [])
          setOcupantes(agenda.filter((i) => i.salaId === corpo.salaId && i.atendimentoId !== a.id))
        }
        throw falha
      }
    })
  }

  if (salas.erro) return <Falha erro={salas.erro} aoTentar={salas.recarregar} />
  if (!salas.dados) return <Carregando />
  if (salas.dados.length === 0) {
    return (
      <>
        <p>Cadastre uma sala antes de marcar o velório.</p>
        <div className="acoes">
          <Link className="botao principal" to="/agenda#salas">Cadastrar sala</Link>
          <button type="button" className="botao" onClick={aoFechar}>Voltar</button>
        </div>
      </>
    )
  }

  return (
    <form onSubmit={salvar} ref={form}>
      <Campo rotulo="Sala" como="select" name="salaId" required autoFocus defaultValue={a.velorio?.salaId ?? ''} erro={erro?.campos.salaId}>
        <option value="" disabled>Escolha a sala</option>
        {salas.dados.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
      </Campo>
      <Campo rotulo="Início" type="datetime-local" name="inicio" required value={inicio} onChange={(e) => setInicio(e.target.value)} erro={erro?.campos.inicio} />
      <Campo rotulo="Fim" type="datetime-local" name="fim" required min={inicio} defaultValue={a.velorio ? paraLocal(a.velorio.fim) : ''} erro={erro?.campos.fim} />
      <Alerta erro={erro}>
        {ocupantes.length > 0 && (
          <>
            <p>Já marcado nesta sala:</p>
            <ul>{ocupantes.map((o) => <li key={o.id}><strong>{o.falecidoNome}</strong>, {periodo(o.inicio, o.fim)}</li>)}</ul>
          </>
        )}
      </Alerta>
      <div className="acoes">
        <button className="botao principal" disabled={enviando}>{enviando ? 'Salvando…' : 'Salvar velório'}</button>
        <button type="button" className="botao" onClick={aoFechar}>Voltar</button>
      </div>
    </form>
  )
}
