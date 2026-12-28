import { useState } from 'react'
import { api } from '../api.js'
import { Alerta, Confirmacao } from '../componentes.jsx'
import { diaHora, paraIso, paraLocal, periodo } from '../formato.js'
import { useEnvio } from '../ganchos.js'
import Horario from './Horario.jsx'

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
  const { enviando, erro, enviar, form } = useEnvio()
  const [v, setV] = useState({
    salaId: a.velorio?.salaId ?? '',
    inicio: a.velorio ? paraLocal(a.velorio.inicio) : '',
    fim: a.velorio ? paraLocal(a.velorio.fim) : '',
  })

  function salvar(e) {
    e.preventDefault()
    const corpo = { salaId: v.salaId, inicio: paraIso(v.inicio), fim: paraIso(v.fim) }
    enviar(async () => aoSalvar(await api(`/atendimentos/${a.id}/velorio`, { metodo: 'PUT', corpo })))
  }

  return (
    <form onSubmit={salvar} ref={form}>
      <Horario v={v} aoMudar={setV} obrigatorio erro={erro} atendimentoId={a.id} autoFocus />
      <Alerta erro={erro} />
      <div className="acoes">
        <button className="botao principal" disabled={enviando}>{enviando ? 'Salvando…' : 'Salvar velório'}</button>
        <button type="button" className="botao" onClick={aoFechar}>Voltar</button>
      </div>
    </form>
  )
}
