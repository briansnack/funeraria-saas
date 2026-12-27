import { Link, useLocation } from 'react-router'
import { api } from '../api.js'
import { Alerta, BotaoTema, Campo } from '../componentes.jsx'
import { useEnvio, useSessao } from '../ganchos.js'

// Arcos de um portal com luz ao fundo, o mesmo desenho do ícone. Só decoração.
const Portal = () => (
  <svg className="portal" viewBox="0 0 400 520" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
    <defs>
      <radialGradient id="luz">
        <stop offset="0" stopColor="#f3c67f" stopOpacity=".6" />
        <stop offset="1" stopColor="#f3c67f" stopOpacity="0" />
      </radialGradient>
    </defs>
    <ellipse className="luz" cx="200" cy="300" rx="190" ry="250" fill="url(#luz)" />
    {[60, 95, 130, 165].map((r, i) => (
      <path key={r} pathLength="1" style={{ animationDelay: `${i * 150}ms`, opacity: 0.85 - i * 0.2 }}
        d={`M${200 - r} 520V230a${r} ${r} 0 0 1 ${2 * r} 0V520`} />
    ))}
  </svg>
)

// Campos sem estado: a senha fica só no input e some com a tela.
function Acesso({ titulo, rota, botao, enviandoTexto, campos, rodape }) {
  const { motivo, setSessao } = useSessao()
  const { enviando, erro, enviar, form } = useEnvio()

  function aoEnviar(e) {
    e.preventDefault()
    const corpo = Object.fromEntries(new FormData(e.currentTarget))
    enviar(async () => setSessao({ usuario: await api(rota, { metodo: 'POST', corpo }) }))
  }

  return (
    <div className="acesso">
      <title>{titulo}</title>
      <div className="acesso-faixa">
        <Portal />
        <p>Atendimentos, documentos e agenda de velórios da sua funerária.</p>
      </div>
      <BotaoTema />
      <main>
        <h1>{titulo}</h1>
        {motivo === 'expirou' && !erro && <p className="aviso" role="status">Sua sessão terminou. Entre novamente para continuar.</p>}
        <form onSubmit={aoEnviar} ref={form}>
          <Alerta erro={erro} />
          {campos.map((c) => (
            <Campo key={c.name} required erro={erro?.campos[c.name]} {...c} />
          ))}
          <button className="botao principal" disabled={enviando}>{enviando ? enviandoTexto : botao}</button>
        </form>
        {rodape}
      </main>
    </div>
  )
}

export function Entrar() {
  const { state } = useLocation()
  return (
    <Acesso
      titulo="Entrar"
      rota="/auth/login"
      botao="Entrar"
      enviandoTexto="Entrando…"
      campos={[
        { name: 'email', rotulo: 'E-mail', type: 'email', autoComplete: 'username' },
        { name: 'senha', rotulo: 'Senha', type: 'password', autoComplete: 'current-password' },
      ]}
      rodape={<p>Ainda não tem conta? <Link to="/criar-conta" state={state}>Criar conta</Link></p>}
    />
  )
}

export function CriarConta() {
  return (
    <Acesso
      titulo="Criar conta"
      rota="/auth/cadastro"
      botao="Criar conta"
      enviandoTexto="Criando…"
      campos={[
        { name: 'nomeFuneraria', rotulo: 'Nome da funerária', autoComplete: 'organization' },
        { name: 'nome', rotulo: 'Seu nome', autoComplete: 'name' },
        { name: 'email', rotulo: 'E-mail', type: 'email', autoComplete: 'username' },
        { name: 'senha', rotulo: 'Senha', type: 'password', autoComplete: 'new-password', minLength: 6, dica: 'Pelo menos 6 caracteres, com letra maiúscula, letra minúscula, número e símbolo.' },
      ]}
      rodape={<p>Já tem conta? <Link to="/entrar">Entrar</Link></p>}
    />
  )
}
