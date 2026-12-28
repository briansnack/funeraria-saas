import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { api } from '../api.js'
import { Alerta, Carregando, Confirmacao, Falha } from '../componentes.jsx'
import { PAGAMENTO, STATUS, dataPura, dia, diaHora, hora, mascaraCpf, mascaraTelefone, periodo, reais } from '../formato.js'
import { useBusca, useEnvio } from '../ganchos.js'
import Arquivos from './Arquivos.jsx'
import Velorio from './Velorio.jsx'

export default function Detalhe() {
  const { id } = useParams()
  const { state } = useLocation()
  const { dados, erro, recarregar, mudar } = useBusca(`/atendimentos/${id}`)
  const [aviso, setAviso] = useState(state?.aviso ?? '')

  return (
    <>
      {/* O nome do falecido não vai no título: ele ficaria no histórico do navegador. */}
      <title>Atendimento</title>
      <p className="aviso" role="status">{aviso}</p>
      {erro ? <Falha erro={erro} aoTentar={recarregar} />
        : dados ? <Atendimento a={dados} mudar={mudar} avisar={setAviso} />
        : <Carregando />}
    </>
  )
}

function Atendimento({ a, mudar, avisar }) {
  return (
    <article>
      <div className="cabecalho">
        <h1 className="nome">{a.falecidoNome}</h1>
        <Link className="botao" to="editar" replace>Editar dados</Link>
      </div>
      <Situacao a={a} mudar={mudar} avisar={avisar} />
      <div className="detalhe">
        <div className="dados">
          <Grupo titulo="Falecido" itens={[['Data do óbito', dataPura(a.dataObito)], ['CPF', mascaraCpf(a.falecidoCpf)]]} />
          <Grupo titulo="Responsável" itens={[
            ['Nome', a.responsavelNome],
            ['Telefone', <a href={`tel:+55${a.responsavelTelefone}`}>{mascaraTelefone(a.responsavelTelefone)}</a>],
            ['CPF', mascaraCpf(a.responsavelCpf)],
          ]} />
          <Grupo titulo="Sepultamento" itens={[
            ['Local', a.localSepultamento],
            ['Data e hora', a.sepultamentoEm && diaHora(a.sepultamentoEm)],
            ['Observações', a.observacoes],
          ]} />
          <Grupo titulo="Serviço e valor" itens={[
            ['Serviço', a.servicoNome],
            ['Valor', a.servicoId && reais(a.valorCentavos)],
            ['Pagamento', PAGAMENTO[a.formaPagamento]],
          ]} />
          <p className="dica">
            Registrado por {a.criadoPorNome} em {dia(a.criadoEm)} às {hora(a.criadoEm)}. Última alteração em {dia(a.atualizadoEm)} às {hora(a.atualizadoEm)}.
          </p>
        </div>
        <div className="lateral">
          <Velorio a={a} mudar={mudar} avisar={avisar} />
          <Documentos a={a} mudar={mudar} />
          <Arquivos a={a} mudar={mudar} />
        </div>
      </div>
    </article>
  )
}

const Grupo = ({ titulo, itens }) => (
  <section>
    <h2>{titulo}</h2>
    <dl>
      {itens.map(([rotulo, valor]) => (
        <div key={rotulo}>
          <dt>{rotulo}</dt>
          <dd>{valor || <span className="fraco">Não informado</span>}</dd>
        </div>
      ))}
    </dl>
  </section>
)

function Situacao({ a, mudar, avisar }) {
  const [confirmando, setConfirmando] = useState(false)
  const { enviando, erro, enviar } = useEnvio()

  const trocar = (status) =>
    enviar(async () => {
      avisar('')
      // O PUT leva a ficha inteira. Buscar de novo evita desfazer o que um colega acabou de editar.
      const { falecidoNome, falecidoCpf, dataObito, responsavelNome, responsavelCpf, responsavelTelefone,
        localSepultamento, sepultamentoEm, observacoes, servicoId, formaPagamento } = await api(`/atendimentos/${a.id}`)
      const salvo = await api(`/atendimentos/${a.id}`, {
        metodo: 'PUT',
        corpo: { falecidoNome, falecidoCpf, dataObito, responsavelNome, responsavelCpf, responsavelTelefone,
          localSepultamento, sepultamentoEm, observacoes, servicoId, formaPagamento, status },
      })
      mudar(() => salvo)
      avisar(`Situação alterada para “${STATUS[status]}”.`)
    })

  return (
    <>
      <div className="situacao" role="group" aria-label="Situação do atendimento" aria-busy={enviando}>
        {Object.entries(STATUS).map(([valor, nome]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={valor === a.status}
            onClick={() => {
              if (valor === a.status) return
              if (valor === 'cancelado') setConfirmando(true)
              else trocar(valor)
            }}
          >
            <span className={`status status-${valor}`}>{nome}</span>
          </button>
        ))}
      </div>
      <Alerta erro={erro} />
      {confirmando && (
        <Confirmacao titulo="Cancelar este atendimento?" acao="Cancelar atendimento" aoFechar={() => setConfirmando(false)} aoConfirmar={() => trocar('cancelado')}>
          {a.velorio ? (
            <p>
              O velório na {a.velorio.salaNome} ({periodo(a.velorio.inicio, a.velorio.fim)}) sairá da agenda e o horário
              ficará livre. Se o atendimento for reaberto, será preciso marcar o velório de novo.
            </p>
          ) : <p>Enquanto estiver cancelado, o atendimento não aceita velório.</p>}
        </Confirmacao>
      )}
    </>
  )
}

function Documentos({ a, mudar }) {
  const [salvando, setSalvando] = useState([])
  const [erro, setErro] = useState(null)
  const entregues = a.documentos.filter((d) => d.entregue).length

  const marcar = (id, entregue) =>
    mudar((atual) => ({ ...atual, documentos: atual.documentos.map((d) => (d.id === id ? { ...d, entregue } : d)) }))

  async function alternar(doc) {
    // Um pedido por vez em cada documento, senão as respostas podem chegar trocadas.
    if (salvando.includes(doc.id)) return
    setSalvando((s) => [...s, doc.id])
    setErro(null)
    marcar(doc.id, !doc.entregue)
    try {
      await api(`/atendimentos/${a.id}/documentos/${doc.id}`, { metodo: 'PATCH', corpo: { entregue: !doc.entregue } })
    } catch (e) {
      marcar(doc.id, doc.entregue)
      setErro(e)
    } finally {
      setSalvando((s) => s.filter((id) => id !== doc.id))
    }
  }

  return (
    <section>
      <h2>Documentos <span className="contagem">{entregues} de {a.documentos.length} entregues</span></h2>
      <progress value={entregues} max={a.documentos.length} aria-hidden="true" />
      <Alerta erro={erro} />
      <ul className="documentos">
        {a.documentos.map((d) => (
          <li key={d.id}>
            <label>
              <input type="checkbox" checked={d.entregue} onChange={() => alternar(d)} />
              <span>{d.nome}</span>
              {!d.entregue && <span className="pendente">Pendente</span>}
            </label>
          </li>
        ))}
      </ul>
    </section>
  )
}
