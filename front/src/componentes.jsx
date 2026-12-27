import { useId, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import { STATUS, digitos } from './formato.js'

export function Campo({ rotulo, dica, erro, como: Tag = 'input', opcional, children, ...props }) {
  const id = useId()
  const descricao = [dica && `${id}-dica`, erro && `${id}-erro`].filter(Boolean).join(' ')
  return (
    <div className="campo">
      <label htmlFor={id}>
        {rotulo} {opcional && <span className="fraco">(opcional)</span>}
      </label>
      <Tag id={id} aria-invalid={erro ? true : undefined} aria-describedby={descricao || undefined} {...props}>
        {children}
      </Tag>
      {dica && <p className="dica" id={`${id}-dica`}>{dica}</p>}
      {erro && <p className="erro-campo" id={`${id}-erro`}>{erro}</p>}
    </div>
  )
}

// Reaplicar a máscara joga o cursor para o fim; aqui ele volta para depois do mesmo dígito,
// para dar para corrigir um número no meio do CPF.
export function CampoMascara({ mascara, aoMudar, ...props }) {
  function mudar({ target: el }) {
    let faltam = digitos(el.value.slice(0, el.selectionStart)).length
    const novo = mascara(el.value)
    flushSync(() => aoMudar(novo))
    let posicao = 0
    while (faltam > 0 && posicao < novo.length) if (/\d/.test(novo[posicao++])) faltam--
    el.setSelectionRange(posicao, posicao)
  }
  return <Campo type="text" inputMode="numeric" onChange={mudar} {...props} />
}

export const Alerta = ({ erro, children }) =>
  erro ? (
    <div className="alerta" role="alert">
      <p>{erro.message}</p>
      {children}
    </div>
  ) : null

export const Carregando = () => <p className="fraco espera" role="status">Carregando…</p>

export const Falha = ({ erro, aoTentar }) => (
  <Alerta erro={erro}>
    <button type="button" className="botao" onClick={aoTentar}>Tentar de novo</button>
  </Alerta>
)

export const Status = ({ valor }) => <span className={`status status-${valor}`}>{STATUS[valor]}</span>

export function Confirmacao({ titulo, acao, aoConfirmar, aoFechar, children }) {
  const ref = useRef(null)
  const id = useId()
  useLayoutEffect(() => {
    // showModal prende o foco e o devolve a quem abriu. Precisa fechar antes de o React tirar
    // o elemento da página, senão o foco se perde; por isso useLayoutEffect.
    const dialogo = ref.current
    dialogo.showModal()
    return () => dialogo.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); aoFechar() }}>
      <h2 id={id}>{titulo}</h2>
      {children}
      <div className="acoes">
        <button type="button" className="botao" onClick={aoFechar}>Voltar</button>
        <button type="button" className="botao perigo" onClick={() => { aoFechar(); aoConfirmar() }}>{acao}</button>
      </div>
    </dialog>
  )
}
