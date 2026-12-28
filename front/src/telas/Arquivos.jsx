import { useState } from 'react'
import { api } from '../api.js'
import { Alerta, Confirmacao } from '../componentes.jsx'
import { dia, tamanho } from '../formato.js'
import { useEnvio } from '../ganchos.js'

const LIMITE = 10 * 1024 * 1024

export default function Arquivos({ a, mudar }) {
  const [aviso, setAviso] = useState('')
  const [excluindo, setExcluindo] = useState(null)
  const { enviando, erro, enviar } = useEnvio()

  function escolher({ target }) {
    const escolhidos = [...target.files]
    target.value = '' // Permite escolher de novo o mesmo arquivo depois de um erro.
    if (!escolhidos.length) return
    setAviso('')
    enviar(async () => {
      const grande = escolhidos.find((f) => f.size > LIMITE)
      if (grande) throw Object.assign(new Error(`“${grande.name}” passa de 10 MB. Envie uma versão menor.`), { campos: {} })
      // Um por vez: se um falhar, os anteriores já ficaram salvos e aparecem na lista.
      for (const arquivo of escolhidos) {
        const novo = await api(`/atendimentos/${a.id}/arquivos`, { metodo: 'POST', arquivo })
        mudar((atual) => ({ ...atual, arquivos: [...atual.arquivos, novo] }))
      }
      setAviso(escolhidos.length > 1 ? `${escolhidos.length} arquivos enviados.` : 'Arquivo enviado.')
    })
  }

  const excluir = (id) =>
    enviar(async () => {
      setAviso('')
      await api(`/atendimentos/${a.id}/arquivos/${id}`, { metodo: 'DELETE' })
      mudar((atual) => ({ ...atual, arquivos: atual.arquivos.filter((x) => x.id !== id) }))
      setAviso('Arquivo excluído.')
    })

  return (
    <section>
      <h2>Arquivos</h2>
      {a.arquivos.length === 0 && <p className="fraco">Nenhum arquivo enviado.</p>}
      <ul className="arquivos">
        {a.arquivos.map((f) => (
          <li key={f.id}>
            <div>
              <a href={`/api/atendimentos/${a.id}/arquivos/${f.id}`} target="_blank" rel="noopener">{f.nome}</a>
              <p>{tamanho(f.tamanho)}, enviado por {f.enviadoPorNome} em {dia(f.criadoEm)}</p>
            </div>
            <button type="button" className="botao perigo" disabled={enviando} aria-label={`Excluir ${f.nome}`} onClick={() => setExcluindo(f)}>Excluir</button>
          </li>
        ))}
      </ul>
      <p className="aviso" role="status">{aviso}</p>
      <Alerta erro={erro} />
      <label className="botao enviar">
        {enviando ? 'Aguarde…' : 'Enviar arquivo'}
        <input type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" disabled={enviando} onChange={escolher} />
      </label>
      <p className="dica">PDF ou imagem, até 10 MB cada. Só quem registrou o atendimento e o dono conseguem ver.</p>
      {excluindo && (
        <Confirmacao titulo="Excluir este arquivo?" acao="Excluir arquivo" aoFechar={() => setExcluindo(null)} aoConfirmar={() => excluir(excluindo.id)}>
          <p>“{excluindo.nome}” será apagado e não poderá ser recuperado.</p>
        </Confirmacao>
      )}
    </section>
  )
}
