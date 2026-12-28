import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, Route, Routes, useLocation } from 'react-router'
import { api } from './api.js'
import { Sessao, useEnvio, useSessao, useVoltar } from './ganchos.js'
import { Alerta, BotaoTema, BotaoVoltar, Carregando, Falha } from './componentes.jsx'
import Fundo from './Fundo.jsx'
import { CriarConta, Entrada, Entrar } from './telas/Acesso.jsx'
import Atendimentos from './telas/Atendimentos.jsx'
import Formulario from './telas/Formulario.jsx'
import Detalhe from './telas/Detalhe.jsx'
import Agenda from './telas/Agenda.jsx'
import Equipe from './telas/Equipe.jsx'
import Historico from './telas/Historico.jsx'
import Valores from './telas/Valores.jsx'

export default function App() {
  // usuario: undefined enquanto não se sabe, null sem sessão.
  const [sessao, setSessao] = useState({})
  const [erro, setErro] = useState(null)

  function verificar() {
    setErro(null)
    api('/auth/eu').then(
      (usuario) => setSessao({ usuario }),
      (e) => (e.status === 401 ? setSessao({ usuario: null }) : setErro(e)),
    )
  }
  useEffect(verificar, [])

  useEffect(() => {
    const encerrar = () => setSessao((s) => (s.usuario ? { usuario: null, motivo: 'expirou' } : s))
    window.addEventListener('sessao-encerrada', encerrar)
    return () => window.removeEventListener('sessao-encerrada', encerrar)
  }, [])

  if (erro) return <main className="pagina"><Falha erro={erro} aoTentar={verificar} /></main>
  if (sessao.usuario === undefined) return <main className="pagina"><Carregando /></main>

  return (
    <Sessao value={{ ...sessao, setSessao }}>
      {sessao.entrou && <Entrada aoTerminar={() => setSessao((s) => ({ ...s, entrou: false }))} />}
      <Routes>
        <Route element={<Publica />}>
          <Route path="/entrar" element={<Entrar />} />
          <Route path="/criar-conta" element={<CriarConta />} />
        </Route>
        <Route element={<Protegida />}>
          <Route path="/" element={<Navigate to="/atendimentos" replace />} />
          <Route path="/atendimentos" element={<Atendimentos />} />
          <Route path="/atendimentos/novo" element={<Formulario />} />
          <Route path="/atendimentos/:id" element={<Detalhe />} />
          <Route path="/atendimentos/:id/editar" element={<Formulario />} />
          <Route path="/agenda" element={<Agenda />} />
          {/* Só evita mostrar uma tela sem dados: quem nega o acesso é a API. */}
          {sessao.usuario?.papel === 'dono' && (
            <>
              <Route path="/valores" element={<Valores />} />
              <Route path="/historico" element={<Historico />} />
              <Route path="/equipe" element={<Equipe />} />
            </>
          )}
          <Route path="*" element={<NaoEncontrada />} />
        </Route>
      </Routes>
    </Sessao>
  )
}

function Publica() {
  const { usuario } = useSessao()
  const { state } = useLocation()
  return usuario ? <Navigate to={state?.de ?? '/atendimentos'} replace /> : <Outlet />
}

// Só organiza a navegação. Quem protege os dados é a API, que confere a sessão em cada pedido.
function Protegida() {
  const { usuario, motivo, setSessao } = useSessao()
  const { pathname, search } = useLocation()
  const { enviando, erro, enviar } = useEnvio()
  const voltar = useVoltar()
  const conteudo = useRef(null)
  const primeira = useRef(true)

  // Numa troca de tela sem recarregar, leitor de tela e teclado precisam recomeçar do conteúdo.
  useEffect(() => {
    if (primeira.current) {
      primeira.current = false
      return
    }
    window.scrollTo(0, 0)
    conteudo.current?.focus({ preventScroll: true })
  }, [pathname])

  if (!usuario) {
    // Quem saiu por vontade própria não deixa para a próxima pessoa o endereço em que estava.
    return <Navigate to="/entrar" replace state={motivo === 'saiu' ? null : { de: pathname + search }} />
  }

  const sair = () =>
    enviar(async () => {
      await api('/auth/logout', { metodo: 'POST' })
      setSessao({ usuario: null, motivo: 'saiu' })
    })

  return (
    <>
      <Fundo />
      <a className="pular" href="#conteudo">Ir para o conteúdo</a>
      <header className="topo">
        <div className="topo-dentro">
          <Link className="empresa" to="/atendimentos" title="Ir para o início">{usuario.funeraria.nome}</Link>
          <nav aria-label="Principal">
            <NavLink to="/atendimentos">Atendimentos</NavLink>
            <NavLink to="/agenda">Agenda</NavLink>
            {usuario.papel === 'dono' && (
              <>
                <NavLink to="/valores">Valores</NavLink>
                <NavLink to="/historico">Histórico</NavLink>
                <NavLink to="/equipe">Equipe</NavLink>
              </>
            )}
          </nav>
          <div className="conta">
            <span>{usuario.nome}</span>
            <BotaoTema />
            <button type="button" onClick={sair} disabled={enviando}>Sair</button>
          </div>
        </div>
      </header>
      <main id="conteudo" className="pagina" tabIndex={-1} ref={conteudo}>
        {voltar && <BotaoVoltar aoVoltar={voltar} />}
        <Alerta erro={erro} />
        <Outlet />
      </main>
    </>
  )
}

const NaoEncontrada = () => (
  <>
    <title>Página não encontrada</title>
    <h1>Página não encontrada</h1>
    <p><Link to="/atendimentos">Ir para os atendimentos</Link></p>
  </>
)
