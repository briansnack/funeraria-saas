import { Link, useSearchParams } from 'react-router'
import { Carregando, Falha, FiltroPessoa, Status } from '../componentes.jsx'
import { STATUS, dataPura, dia, inicioDoDia, reais } from '../formato.js'
import { useBusca, useSessao } from '../ganchos.js'

// Só os filtros preenchidos vão para o endereço.
const filtros = (valores) => new URLSearchParams(Object.entries(valores).filter(([, valor]) => valor))

export default function Atendimentos() {
  const dono = useSessao().usuario.papel === 'dono'
  const [parametros, setParametros] = useSearchParams()
  const pessoa = parametros.get('pessoa') ?? ''
  const status = Object.hasOwn(STATUS, parametros.get('status') ?? '') ? parametros.get('status') : ''
  const de = parametros.get('de') ?? ''
  const ate = parametros.get('ate') ?? ''
  const atual = { status, pessoa, de, ate }
  const { dados, erro, recarregar } = useBusca(`/atendimentos?${filtros({
    status, usuarioId: pessoa, inicio: inicioDoDia(de), fim: inicioDoDia(ate, 1), // O dia final entra inteiro.
  })}`)
  // replace: digitar uma data não enche o botão de voltar do navegador.
  const filtrar = (novo) => setParametros(filtros({ ...atual, ...novo }), { replace: true })

  return (
    <>
      <title>Atendimentos</title>
      <div className="cabecalho">
        <h1>Atendimentos</h1>
        <Link className="botao principal" to="/atendimentos/novo">Novo atendimento</Link>
      </div>
      <nav className="filtros" aria-label="Filtrar por situação">
        {[['', 'Todos'], ...Object.entries(STATUS)].map(([valor, nome]) => (
          <Link key={valor} to={`/atendimentos?${filtros({ ...atual, status: valor })}`} aria-current={valor === status ? 'true' : undefined}>
            {nome}
          </Link>
        ))}
      </nav>
      <div className="filtros-valores" role="group" aria-label="Filtrar por registro">
        {dono && <FiltroPessoa valor={pessoa} aoMudar={(id) => filtrar({ pessoa: id })} />}
        <label className="filtro">Registrado de<input type="date" value={de} max={ate || undefined} onChange={(e) => filtrar({ de: e.target.value })} /></label>
        <label className="filtro">Até<input type="date" value={ate} min={de || undefined} onChange={(e) => filtrar({ ate: e.target.value })} /></label>
        {(de || ate) && <button type="button" className="botao" onClick={() => filtrar({ de: '', ate: '' })}>Limpar datas</button>}
      </div>
      {erro ? <Falha erro={erro} aoTentar={recarregar} />
        : !dados ? <Carregando />
        : dados.length === 0 ? (
          <p className="vazio">
            {de && ate && de > ate ? 'A data final é anterior à inicial. Confira as datas.' : de || ate ? 'Nenhum atendimento registrado nessas datas com esse filtro.' : pessoa ? 'Nenhum atendimento desta pessoa com esse filtro.' : status ? `Nenhum atendimento com a situação “${STATUS[status]}”.` : 'Nenhum atendimento registrado. Use “Novo atendimento” para registrar o primeiro.'}
          </p>
        ) : <Tabela itens={dados} dono={dono} />}
    </>
  )
}

function Tabela({ itens, dono }) {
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
            <th scope="col">Valor</th>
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
              <td data-rotulo="Valor">{reais(a.valorCentavos)}</td>
              <td data-rotulo="Registrado"><span>{dia(a.criadoEm)}{dono && <span className="autor">{a.criadoPorNome}</span>}</span></td>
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
