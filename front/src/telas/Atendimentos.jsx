import { Link, useSearchParams } from 'react-router'
import { Carregando, Falha, Status } from '../componentes.jsx'
import { STATUS, dataPura, dia } from '../formato.js'
import { useBusca } from '../ganchos.js'

export default function Atendimentos() {
  const [parametros] = useSearchParams()
  const status = Object.hasOwn(STATUS, parametros.get('status') ?? '') ? parametros.get('status') : ''
  const { dados, erro, recarregar } = useBusca(`/atendimentos${status && `?status=${status}`}`)

  return (
    <>
      <title>Atendimentos</title>
      <div className="cabecalho">
        <h1>Atendimentos</h1>
        <Link className="botao principal" to="/atendimentos/novo">Novo atendimento</Link>
      </div>
      <nav className="filtros" aria-label="Filtrar por situação">
        {[['', 'Todos'], ...Object.entries(STATUS)].map(([valor, nome]) => (
          <Link key={valor} to={valor ? `?status=${valor}` : '/atendimentos'} aria-current={valor === status ? 'true' : undefined}>
            {nome}
          </Link>
        ))}
      </nav>
      {erro ? <Falha erro={erro} aoTentar={recarregar} />
        : !dados ? <Carregando />
        : dados.length === 0 ? (
          <p className="vazio">
            {status ? `Nenhum atendimento com a situação “${STATUS[status]}”.` : 'Nenhum atendimento registrado. Use “Novo atendimento” para registrar o primeiro.'}
          </p>
        ) : <Tabela itens={dados} />}
    </>
  )
}

function Tabela({ itens }) {
  return (
    <>
      <table className="lista">
        <thead>
          <tr>
            <th scope="col">Falecido</th>
            <th scope="col">Óbito</th>
            <th scope="col">Responsável</th>
            <th scope="col">Documentos</th>
            <th scope="col">Situação</th>
            <th scope="col">Registrado</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((a) => (
            <tr key={a.id}>
              <th scope="row"><Link to={`/atendimentos/${a.id}`}>{a.falecidoNome}</Link></th>
              <td data-rotulo="Óbito">{dataPura(a.dataObito)}</td>
              <td data-rotulo="Responsável">{a.responsavelNome}</td>
              <td data-rotulo="Documentos"><Progresso feitos={a.documentosEntregues} total={a.documentosTotal} /></td>
              <td data-rotulo="Situação"><Status valor={a.status} /></td>
              <td data-rotulo="Registrado">{dia(a.criadoEm)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {itens.length >= 200 && <p className="dica">Mostrando os 200 mais recentes. Use o filtro para encontrar os demais.</p>}
    </>
  )
}

const Progresso = ({ feitos, total }) => (
  <span className="progresso">
    {feitos} de {total}
    <span className="tracos" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => <i key={i} className={i < feitos ? 'feito' : undefined} />)}
    </span>
  </span>
)
