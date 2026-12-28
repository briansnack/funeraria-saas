import { useEffect } from 'react'
import { Link } from 'react-router'
import { Alerta, Campo } from '../componentes.jsx'
import { paraIso, periodo } from '../formato.js'
import { useBusca } from '../ganchos.js'

// Início, fim e sala do velório, com a conferência feita enquanto a pessoa escolhe.
// É só um aviso adiantado: quem garante que duas reservas não se cruzam é o banco, ao salvar.
export default function Horario({ v, aoMudar, erro, prefixo = '', atendimentoId, autoFocus }) {
  const salas = useBusca('/salas')
  const completo = v.inicio && v.fim > v.inicio
  const consulta = useBusca(completo ? `/disponibilidade?${new URLSearchParams({
    inicio: paraIso(v.inicio), fim: paraIso(v.fim), ...(atendimentoId && { atendimentoId }),
  })}` : null)

  // Alguém reservou entre a conferência e o envio: mostra a situação atual.
  const conflito = erro?.codigo === 'conflito_horario' && erro
  const { recarregar } = consulta
  useEffect(() => {
    if (conflito) recarregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só quando surge um conflito novo
  }, [conflito])

  // O cadastro de salas abre em outra aba, para não perder o que já foi digitado; na volta, busca as novas.
  const semSalas = salas.dados?.length === 0
  const buscarSalas = salas.recarregar
  useEffect(() => {
    if (!semSalas) return
    window.addEventListener('focus', buscarSalas)
    return () => window.removeEventListener('focus', buscarSalas)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarregar muda a cada render, mas faz sempre o mesmo
  }, [semSalas])

  const ocupada = (id) => consulta.dados?.find((s) => s.id === id)?.ocupada
  const daEscolhida = ocupada(v.salaId)
  const campo = (nome) => ({
    name: nome, value: v[nome], required: true, erro: erro?.campos[prefixo + nome],
    onChange: (e) => aoMudar({ ...v, [nome]: e.target.value }),
  })

  return (
    <>
      <div className="par">
        <Campo rotulo="Início" type="datetime-local" autoFocus={autoFocus} {...campo('inicio')} />
        <Campo rotulo="Fim" type="datetime-local" min={v.inicio} {...campo('fim')} />
      </div>
      <Campo rotulo="Sala" como="select" {...campo('salaId')}>
        <option value="">Escolha a sala</option>
        {salas.dados?.map((s) => (
          <option key={s.id} value={s.id}>{s.nome}{ocupada(s.id) && (ocupada(s.id).length ? ' (ocupada)' : ' (livre)')}</option>
        ))}
      </Campo>
      <div role="status">
        {daEscolhida?.length === 0 && <p className="livre">Sala livre neste dia e horário.</p>}
        {daEscolhida?.length > 0 && (
          <p className="erro-campo">Sala ocupada: {daEscolhida.map((o) => periodo(o.inicio, o.fim)).join('; ')}. Escolha outra sala ou outro horário.</p>
        )}
        {semSalas && <p>Nenhuma sala cadastrada. <Link to="/agenda#salas" target="_blank">Cadastrar sala em outra aba</Link></p>}
      </div>
      <Alerta erro={salas.erro ?? consulta.erro} />
    </>
  )
}
