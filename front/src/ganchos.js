import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api } from './api.js'

export const Sessao = createContext(null)
export const useSessao = () => useContext(Sessao)

// Volta à tela anterior. Sem uma (página aberta direto pelo endereço), vai para a tela acima dela.
// Devolve null na tela inicial, que não tem para onde voltar.
export function useVoltar() {
  const navegar = useNavigate()
  const { pathname } = useLocation()
  if (pathname === '/atendimentos') return null
  // Da edição, sempre para a ficha: ela dá lugar à edição no histórico do navegador.
  if (pathname.endsWith('/editar')) return () => navegar(pathname.replace(/\/editar$/, ''), { replace: true })
  // idx é a posição que o React Router guarda no histórico; 0 é a primeira tela aberta no sistema.
  if (window.history.state?.idx > 0) return () => navegar(-1)
  return () => navegar('/atendimentos', { replace: true })
}

// Com caminho nulo, não busca nada.
export function useBusca(caminho) {
  const [estado, setEstado] = useState({})
  const [vez, setVez] = useState(0)

  useEffect(() => {
    if (!caminho) return
    const controle = new AbortController()
    const guardar = (novo) => !controle.signal.aborted && setEstado({ caminho, ...novo })
    api(caminho, { signal: controle.signal }).then(
      (dados) => guardar({ dados }),
      (erro) => guardar({ erro }),
    )
    return () => controle.abort()
  }, [caminho, vez])

  // Ao trocar de filtro ou de semana, não mostra o resultado anterior como se fosse o novo.
  const { dados, erro } = estado.caminho === caminho ? estado : {}
  return {
    dados,
    erro,
    recarregar: () => {
      setEstado({})
      setVez((v) => v + 1)
    },
    mudar: (fn) => setEstado((e) => (e.dados ? { ...e, dados: fn(e.dados) } : e)),
  }
}

// Envio de formulário ou ação: impede clique duplo, guarda o erro e leva o foco ao primeiro campo recusado.
export function useEnvio() {
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState(null)
  const ocupado = useRef(false)
  const form = useRef(null)

  useEffect(() => {
    if (erro) form.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [erro])

  async function enviar(acao) {
    if (ocupado.current) return
    ocupado.current = true
    setEnviando(true)
    setErro(null)
    try {
      await acao()
    } catch (e) {
      setErro(e)
    } finally {
      ocupado.current = false
      setEnviando(false)
    }
  }
  return { enviando, erro, enviar, form }
}
