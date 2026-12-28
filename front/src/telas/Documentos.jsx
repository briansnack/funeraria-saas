import { useState } from 'react'
import { api } from '../api.js'
import { Alerta } from '../componentes.jsx'
import { dia, tamanho } from '../formato.js'

const LIMITE = 10 * 1024 * 1024

export default function Documentos({ a, mudar, avisar }) {
  const [ocupados, setOcupados] = useState([])
  const [erro, setErro] = useState(null)
  const entregues = a.documentos.filter((d) => d.entregue).length

  const trocarNaLista = (id, novo) =>
    mudar((atual) => ({ ...atual, documentos: atual.documentos.map((d) => (d.id === id ? { ...d, ...novo } : d)) }))

  // Um pedido por vez em cada documento, senão as respostas podem chegar trocadas.
  async function fazer(id, acao) {
    if (ocupados.includes(id)) return
    setOcupados((o) => [...o, id])
    setErro(null)
    avisar('')
    try {
      await acao()
    } catch (e) {
      setErro(e)
    } finally {
      setOcupados((o) => o.filter((x) => x !== id))
    }
  }

  const alternar = (doc) =>
    fazer(doc.id, async () => {
      const entregue = !doc.entregue
      trocarNaLista(doc.id, { entregue }) // Mostra na hora e desfaz se der errado.
      try {
        await api(`/atendimentos/${a.id}/documentos/${doc.id}`, { metodo: 'PATCH', corpo: { entregue } })
      } catch (e) {
        trocarNaLista(doc.id, { entregue: doc.entregue })
        throw e
      }
    })

  function escolher(doc, campo) {
    const [arquivo] = campo.files
    campo.value = '' // Permite escolher de novo o mesmo arquivo depois de um erro.
    if (!arquivo) return
    fazer(doc.id, async () => {
      if (arquivo.size > LIMITE) {
        throw Object.assign(new Error(`“${arquivo.name}” passa de 10 MB. Envie uma versão menor.`), { campos: {} })
      }
      trocarNaLista(doc.id, await api(`/atendimentos/${a.id}/documentos/${doc.id}/arquivo`, { metodo: 'PUT', arquivo }))
      avisar(`${doc.nome}: ${doc.arquivo ? 'documento trocado' : 'documento enviado'}.`)
    })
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
            <div className="do-documento">
              {d.arquivo && (
                <a className="botao" href={`/api/atendimentos/${a.id}/documentos/${d.id}/arquivo`} target="_blank" rel="noopener"
                  aria-label={`Ver documento: ${d.nome}`}
                  title={`${d.arquivo.nome} (${tamanho(d.arquivo.tamanho)}), enviado por ${d.arquivo.enviadoPorNome} em ${dia(d.arquivo.criadoEm)}`}>
                  Ver documento
                </a>
              )}
              <label className="botao enviar">
                {ocupados.includes(d.id) ? 'Aguarde…' : d.arquivo ? 'Trocar' : 'Enviar documento'}
                <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" disabled={ocupados.includes(d.id)}
                  aria-label={`${d.arquivo ? 'Trocar' : 'Enviar'} ${d.nome}`} onChange={(e) => escolher(d, e.target)} />
              </label>
            </div>
          </li>
        ))}
      </ul>
      <p className="dica">PDF ou imagem, até 10 MB. Só quem registrou o atendimento e o dono conseguem ver.</p>
    </section>
  )
}
