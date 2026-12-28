import { useId, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { STATUS, digitos } from './formato.js'
import { useBusca } from './ganchos.js'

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

// O tema inicial é definido por public/tema.js, antes de o React carregar.
export function BotaoTema() {
  const raiz = document.documentElement
  const [tema, setTema] = useState(raiz.dataset.tema)
  const outro = tema === 'escuro' ? 'claro' : 'escuro'

  function trocar({ currentTarget }) {
    const aplicar = () => {
      raiz.dataset.tema = outro
      flushSync(() => setTema(outro))
    }
    try {
      localStorage.setItem('tema', outro)
    } catch {
      // Sem armazenamento, a escolha vale até recarregar a página.
    }
    if (!document.startViewTransition) return aplicar()
    // O novo tema se abre em círculo a partir do botão (animação "revelar" no CSS).
    const { left, top, width, height } = currentTarget.getBoundingClientRect()
    raiz.style.setProperty('--x', `${left + width / 2}px`)
    raiz.style.setProperty('--y', `${top + height / 2}px`)
    document.startViewTransition(aplicar)
  }

  return (
    <button type="button" className="tema" onClick={trocar} aria-label={`Mudar para o modo ${outro}`} title={`Modo ${outro}`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {outro === 'claro'
          ? <><circle cx="12" cy="12" r="4.5" /><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" /></>
          : <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />}
      </svg>
    </button>
  )
}

// Filtro por pessoa da equipe, usado nas telas do dono.
export function FiltroPessoa({ valor, aoMudar }) {
  const { dados } = useBusca('/usuarios')
  return (
    <label className="filtro">
      Mostrar{' '}
      <select value={valor} onChange={(e) => aoMudar(e.target.value)}>
        <option value="">Toda a equipe</option>
        {dados?.map((u) => <option key={u.id} value={u.id}>{u.nome}{!u.ativo && ' (desativado)'}</option>)}
      </select>
    </label>
  )
}

export const BotaoVoltar = ({ aoVoltar }) => (
  <button type="button" className="voltar" onClick={aoVoltar} aria-label="Voltar" title="Voltar">
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4.5M11 5.5 4.5 12l6.5 6.5" /></svg>
  </button>
)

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
