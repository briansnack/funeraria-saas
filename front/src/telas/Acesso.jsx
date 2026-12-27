import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { api } from '../api.js'
import { Alerta, BotaoTema, BotaoVoltar, Campo } from '../componentes.jsx'
import { useEnvio, useSessao } from '../ganchos.js'

// Pontos de luz que sobem pelo portal: [x, raio, duração em s, atraso em s, desvio lateral].
// O atraso negativo faz cada um já começar no meio do caminho, sem esperar o primeiro ciclo.
const FAGULHAS = [
  [150, 1.6, 13, -2, 14], [172, 1, 17, -9, -10], [190, 2.2, 15, -5, 18], [205, 1.2, 11, -1, -16], [222, 1.8, 18, -12, 10],
  [240, 1, 14, -7, -12], [128, 1.2, 19, -15, 16], [262, 1.5, 16, -3, -18], [104, 1, 21, -11, 12], [288, 1.1, 20, -17, -8],
  [180, 1.3, 12, -10, -14], [214, .9, 16, -14, 15], [84, 1.3, 23, -6, 10], [312, 1.4, 22, -19, -12],
]

const RAIOS = [60, 95, 130, 165]
const arco = (r) => `M${200 - r} 520V230a${r} ${r} 0 0 1 ${2 * r} 0V520`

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
    {RAIOS.map((r, i) => (
      <path key={r} pathLength="1" style={{ animationDelay: `${i * 150}ms`, opacity: 0.85 - i * 0.2 }}
        d={arco(r)} />
    ))}
    {/* Um brilho percorre cada arco, em ritmos diferentes. */}
    {RAIOS.map((r, i) => (
      <path key={`b${r}`} className="brilho" pathLength="1" d={arco(r)} style={{ animationDuration: `${7 + i * 2}s`, animationDelay: `${2 + i * 1.3}s` }} />
    ))}
    {FAGULHAS.map(([x, r, duracao, atraso, desvio], i) => (
      <circle key={i} className="fagulha" cx={x} cy="470" r={r} style={{ '--desvio': `${desvio}px`, animationDuration: `${duracao}s`, animationDelay: `${atraso}s` }} />
    ))}
  </svg>
)

// Depois do login, o portal cresce, a pessoa passa por ele e a página aparece do outro lado.
// Só decoração: não recebe cliques, então ninguém precisa esperar o fim para usar o sistema.
export const Entrada = ({ aoTerminar }) => (
  <div className="entrada" aria-hidden="true" onAnimationEnd={(e) => e.target === e.currentTarget && aoTerminar()}>
    <div><Portal /></div>
  </div>
)

// Campos sem estado: a senha fica só no input e some com a tela.
function Acesso({ titulo, botao, enviandoTexto, campos, acao, aviso, ajuda, rodape, aoVoltar }) {
  const { enviando, erro, enviar, form } = useEnvio()

  function aoEnviar(e) {
    e.preventDefault()
    const corpo = Object.fromEntries(new FormData(e.currentTarget))
    enviar(() => acao(corpo))
  }

  return (
    <div className="acesso">
      <title>{titulo}</title>
      <div className="acesso-faixa">
        <Portal />
        <p>Atendimentos, documentos e agenda de velórios da sua funerária.</p>
      </div>
      {aoVoltar && <BotaoVoltar aoVoltar={aoVoltar} />}
      <BotaoTema />
      <main>
        <h1>{titulo}</h1>
        {aviso && !erro && <p className="aviso" role="status">{aviso}</p>}
        <form onSubmit={aoEnviar} ref={form}>
          <Alerta erro={erro}>{ajuda?.(erro, form)}</Alerta>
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

const EMAIL = { name: 'email', rotulo: 'E-mail', type: 'email', autoComplete: 'username' }
const SENHA_NOVA = { name: 'senha', type: 'password', autoComplete: 'new-password', minLength: 8, maxLength: 128, dica: 'Pelo menos 8 caracteres.' }

export function Entrar() {
  const { state } = useLocation()
  const { motivo, setSessao } = useSessao()
  // O e-mail da recuperação fica só na memória: não vai para a URL nem para o histórico do navegador.
  const [recuperacao, setRecuperacao] = useState(null)
  const [aviso, setAviso] = useState(motivo === 'expirou' ? 'Sua sessão terminou. Entre novamente para continuar.' : '')

  if (recuperacao) {
    return (
      <Recuperar
        emailInicial={recuperacao.email}
        aoVoltar={() => setRecuperacao(null)}
        aoConcluir={() => {
          setAviso('Senha alterada. Entre com a senha nova.')
          setRecuperacao(null)
        }}
      />
    )
  }

  return (
    <Acesso
      titulo="Entrar"
      botao="Entrar"
      enviandoTexto="Entrando…"
      campos={[EMAIL, { name: 'senha', rotulo: 'Senha', type: 'password', autoComplete: 'current-password' }]}
      acao={async (corpo) => setSessao({ usuario: await api('/auth/login', { metodo: 'POST', corpo }), entrou: true })}
      aviso={aviso}
      ajuda={(erro, form) => ['credenciais_invalidas', 'muitas_tentativas'].includes(erro?.codigo) && (
        <button type="button" className="botao" onClick={() => setRecuperacao({ email: form.current.elements.email.value })}>
          Esqueci a senha
        </button>
      )}
      rodape={<p>Ainda não tem conta? <Link to="/criar-conta" replace state={state}>Criar conta</Link></p>}
    />
  )
}

function Recuperar({ emailInicial, aoVoltar, aoConcluir }) {
  const [email, setEmail] = useState(null)
  const voltar = <button type="button" className="botao" onClick={aoVoltar}>Voltar para entrar</button>

  // A key recria o formulário entre as etapas, para nada de uma passar para a outra.
  if (!email) {
    return (
      <Acesso
        key="pedir"
        titulo="Recuperar senha"
        botao="Enviar código"
        enviandoTexto="Enviando…"
        aviso="Enviaremos um código de 6 números para o e-mail da sua conta."
        campos={[{ ...EMAIL, defaultValue: emailInicial, autoFocus: true }]}
        acao={async (corpo) => {
          await api('/auth/recuperar', { metodo: 'POST', corpo })
          setEmail(corpo.email)
        }}
        aoVoltar={aoVoltar}
        rodape={voltar}
      />
    )
  }
  return (
    <Acesso
      key="redefinir"
      titulo="Criar senha nova"
      botao="Salvar senha nova"
      enviandoTexto="Salvando…"
      // Não afirma que a conta existe: a API também não conta.
      aviso={`Se houver uma conta com ${email}, o código chega em instantes e vale por 15 minutos. Confira também o spam.`}
      campos={[
        { name: 'codigo', rotulo: 'Código recebido', inputMode: 'numeric', autoComplete: 'one-time-code', pattern: '\\s*[0-9]{6}\\s*', title: '6 números', autoFocus: true },
        { ...SENHA_NOVA, rotulo: 'Senha nova' },
      ]}
      acao={async (corpo) => {
        await api('/auth/redefinir', { metodo: 'POST', corpo: { ...corpo, email } })
        aoConcluir()
      }}
      aoVoltar={() => setEmail(null)}
      rodape={(
        <div className="acoes">
          <button type="button" className="botao" onClick={() => setEmail(null)}>Pedir outro código</button>
          {voltar}
        </div>
      )}
    />
  )
}

export function CriarConta() {
  const { setSessao } = useSessao()
  const navegar = useNavigate()
  return (
    <Acesso
      titulo="Criar conta"
      botao="Criar conta"
      enviandoTexto="Criando…"
      campos={[
        { name: 'nomeFuneraria', rotulo: 'Nome da funerária', autoComplete: 'organization' },
        { name: 'nome', rotulo: 'Seu nome', autoComplete: 'name' },
        EMAIL,
        { ...SENHA_NOVA, rotulo: 'Senha' },
      ]}
      acao={async (corpo) => setSessao({ usuario: await api('/auth/cadastro', { metodo: 'POST', corpo }), entrou: true })}
      aoVoltar={() => navegar('/entrar', { replace: true })}
      rodape={<p>Já tem conta? <Link to="/entrar" replace>Entrar</Link></p>}
    />
  )
}
