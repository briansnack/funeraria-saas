import { useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api.js'
import { Alerta, Campo, Carregando, Confirmacao, Falha } from '../componentes.jsx'
import { dia, reais } from '../formato.js'
import { useBusca, useEnvio } from '../ganchos.js'

export default function Equipe() {
  const { dados, erro, recarregar, mudar } = useBusca('/usuarios')
  const [aviso, setAviso] = useState('')

  return (
    <>
      <title>Equipe</title>
      <h1>Equipe</h1>
      <p className="aviso" role="status">{aviso}</p>
      {erro ? <Falha erro={erro} aoTentar={recarregar} />
        : !dados ? <Carregando />
        : (
          <>
            <ul className="equipe">
              {dados.map((u) => (
                <Pessoa key={u.id} u={u} avisar={setAviso}
                  aoMudar={(novo) => mudar((lista) => lista.map((x) => (x.id === novo.id ? novo : x)))} />
              ))}
            </ul>
            <Nova avisar={setAviso} aoCriar={(u) => mudar((lista) => [...lista, u])} />
          </>
        )}
    </>
  )
}

function Pessoa({ u, aoMudar, avisar }) {
  const [confirmando, setConfirmando] = useState(false)
  const { enviando, erro, enviar } = useEnvio()

  const mudarAcesso = (ativo) =>
    enviar(async () => {
      avisar('')
      aoMudar(await api(`/usuarios/${u.id}`, { metodo: 'PATCH', corpo: { ativo } }))
      avisar(ativo ? `${u.nome} voltou a ter acesso.` : `${u.nome} não tem mais acesso.`)
    })

  return (
    <li>
      <div>
        <strong>{u.nome}</strong>
        <span className={`papel ${u.ativo ? `papel-${u.papel}` : ''}`}>{!u.ativo ? 'Desativado' : u.papel === 'dono' ? 'Dono' : 'Funcionário'}</span>
        <p className="fraco">{u.email} · desde {dia(u.criadoEm)}</p>
        <p>
          Vendeu <Link to={`/valores?funcionario=${u.id}`}><strong>{reais(u.vendidoCentavos)}</strong></Link>
          {' '}em {u.vendas} {u.vendas === 1 ? 'atendimento' : 'atendimentos'}
        </p>
      </div>
      <div className="acoes">
        <Link className="botao" to={`/historico?pessoa=${u.id}`} aria-label={`Ver histórico de ${u.nome}`}>Ver histórico</Link>
        {u.papel === 'funcionario' && (u.ativo
          ? <button type="button" className="botao perigo" disabled={enviando} onClick={() => setConfirmando(true)} aria-label={`Desativar ${u.nome}`}>Desativar</button>
          : <button type="button" className="botao" disabled={enviando} onClick={() => mudarAcesso(true)} aria-label={`Reativar ${u.nome}`}>Reativar</button>)}
      </div>
      <Alerta erro={erro} />
      {confirmando && (
        <Confirmacao titulo={`Desativar o acesso de ${u.nome}?`} acao="Desativar acesso" aoFechar={() => setConfirmando(false)} aoConfirmar={() => mudarAcesso(false)}>
          <p>A pessoa sai do sistema na hora e não consegue mais entrar. O que ela fez continua no histórico, e você pode reativar depois.</p>
        </Confirmacao>
      )}
    </li>
  )
}

function Nova({ aoCriar, avisar }) {
  const { enviando, erro, enviar, form } = useEnvio()

  function salvar(e) {
    e.preventDefault()
    const corpo = Object.fromEntries(new FormData(e.currentTarget))
    enviar(async () => {
      avisar('')
      const u = await api('/usuarios', { metodo: 'POST', corpo })
      aoCriar(u)
      form.current.reset()
      avisar(`${u.nome} já pode entrar no sistema.`)
    })
  }

  return (
    <form className="ficha nova-pessoa" onSubmit={salvar} ref={form}>
      <h2>Adicionar funcionário</h2>
      <p className="dica">Cada funcionário vê só os atendimentos que ele mesmo registrou. O dono vê todos, além dos valores, do histórico e da equipe.</p>
      <Campo rotulo="Nome" name="nome" required autoComplete="off" erro={erro?.campos.nome} />
      <Campo rotulo="E-mail" name="email" type="email" required autoComplete="off" erro={erro?.campos.email} />
      <Campo rotulo="Senha inicial" name="senha" type="password" required minLength={8} maxLength={128} autoComplete="new-password"
        dica="Pelo menos 8 caracteres. A pessoa pode trocar depois em “Esqueci a senha”, na tela de entrada." erro={erro?.campos.senha} />
      <Alerta erro={erro} />
      <button className="botao principal" disabled={enviando}>{enviando ? 'Adicionando…' : 'Adicionar à equipe'}</button>
    </form>
  )
}
