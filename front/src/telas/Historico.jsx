import { Link, useSearchParams } from 'react-router'
import { api } from '../api.js'
import { Alerta, Carregando, Falha } from '../componentes.jsx'
import { descreverAcao, dia, diaLocal, hora, semanaLonga } from '../formato.js'
import { useBusca, useEnvio } from '../ganchos.js'

export default function Historico() {
  const [parametros, setParametros] = useSearchParams()
  const pessoa = parametros.get('pessoa') ?? ''
  const equipe = useBusca('/usuarios')

  return (
    <>
      <title>Histórico</title>
      <div className="cabecalho">
        <h1>Histórico</h1>
        <label className="filtro-pessoa">
          Mostrar{' '}
          <select value={pessoa} onChange={(e) => setParametros(e.target.value ? { pessoa: e.target.value } : {})}>
            <option value="">Toda a equipe</option>
            {equipe.dados?.map((u) => <option key={u.id} value={u.id}>{u.nome}{!u.ativo && ' (desativado)'}</option>)}
          </select>
        </label>
      </div>
      <p className="dica">Tudo o que a equipe fez desde a criação da conta, do mais recente ao mais antigo. Nada pode ser apagado pelo sistema.</p>
      {/* A key descarta a lista ao trocar de pessoa, inclusive uma página que ainda esteja chegando. */}
      <Registros key={pessoa} filtro={pessoa && { usuarioId: pessoa }} />
    </>
  )
}

function Registros({ filtro }) {
  const rota = (extra) => `/historico?${new URLSearchParams({ ...filtro, ...extra })}`
  const { dados, erro, recarregar, mudar } = useBusca(rota())
  const mais = useEnvio()

  if (erro) return <Falha erro={erro} aoTentar={recarregar} />
  if (!dados) return <Carregando />
  if (dados.itens.length === 0) return <p className="vazio">Nenhum registro.</p>

  const carregarMais = () =>
    mais.enviar(async () => {
      const pagina = await api(rota({ antes: dados.proximo }))
      mudar((atual) => ({ itens: [...atual.itens, ...pagina.itens], proximo: pagina.proximo }))
    })

  return (
    <>
      <ol className="historico">
        {[...Map.groupBy(dados.itens, (i) => diaLocal(i.criadoEm))].map(([data, itens]) => (
          <li key={data}>
            <h2>{semanaLonga(itens[0].criadoEm)} <span>{dia(itens[0].criadoEm)}</span></h2>
            <ul>{itens.map((i) => <Registro key={i.id} item={i} />)}</ul>
          </li>
        ))}
      </ol>
      <Alerta erro={mais.erro} />
      {dados.proximo
        ? <button type="button" className="botao" disabled={mais.enviando} onClick={carregarMais}>{mais.enviando ? 'Carregando…' : 'Carregar mais antigos'}</button>
        : <p className="dica">Fim do histórico.</p>}
    </>
  )
}

function Registro({ item }) {
  const { texto, documento, alvo } = descreverAcao(item)
  return (
    <li className={`marca-${item.entidade}`}>
      <time dateTime={item.criadoEm}>{hora(item.criadoEm)}</time>
      <span>
        <strong>{item.usuarioNome}</strong> {texto}
        {documento && <> {documento}, de</>}
        {alvo && <> {item.atendimentoId ? <Link to={`/atendimentos/${item.atendimentoId}`}>{alvo}</Link> : <b>{alvo}</b>}</>}
      </span>
    </li>
  )
}
