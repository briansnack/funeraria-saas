import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api } from '../api.js'
import { Alerta, Campo, CampoMascara, Carregando, Falha } from '../componentes.jsx'
import { PAGAMENTO, diaLocal, digitos, mascaraCpf, mascaraTelefone, paraIso, paraLocal, reais } from '../formato.js'
import { useBusca, useEnvio, useVoltar } from '../ganchos.js'
import Horario from './Horario.jsx'

export default function Formulario() {
  const { id } = useParams()
  return id ? <Editar key={id} id={id} /> : <Ficha />
}

function Editar({ id }) {
  const { dados, erro, recarregar } = useBusca(`/atendimentos/${id}`)
  if (erro) return <Falha erro={erro} aoTentar={recarregar} />
  return dados ? <Ficha atendimento={dados} /> : <Carregando />
}

function Ficha({ atendimento: a }) {
  const navegar = useNavigate()
  const { enviando, erro, enviar, form } = useEnvio()
  const servicos = useBusca('/servicos')
  const [velorio, setVelorio] = useState({ salaId: '', inicio: '', fim: '' })
  // Começou a preencher o velório, precisa terminar.
  const comVelorio = Object.values(velorio).some(Boolean)
  const [v, setV] = useState({
    falecidoNome: a?.falecidoNome ?? '',
    falecidoCpf: mascaraCpf(a?.falecidoCpf),
    dataObito: a?.dataObito ?? '',
    responsavelNome: a?.responsavelNome ?? '',
    responsavelCpf: mascaraCpf(a?.responsavelCpf),
    responsavelTelefone: mascaraTelefone(a?.responsavelTelefone),
    localSepultamento: a?.localSepultamento ?? '',
    sepultamentoEm: a?.sepultamentoEm ? paraLocal(a.sepultamentoEm) : '',
    observacoes: a?.observacoes ?? '',
    servicoId: a?.servicoId ?? '',
    formaPagamento: a?.formaPagamento ?? '',
  })
  const voltar = useVoltar()
  const titulo = a ? 'Editar atendimento' : 'Novo atendimento'

  const mudar = (nome, valor) => setV((atual) => ({ ...atual, [nome]: valor }))
  // Computador compartilhado: o navegador não deve sugerir dados de outra família.
  const comum = (nome) => ({ name: nome, value: v[nome], erro: erro?.campos[nome], autoComplete: 'off' })
  const texto = (nome) => ({ ...comum(nome), onChange: (e) => mudar(nome, e.target.value) })
  const mascarado = (nome, mascara) => ({ ...comum(nome), mascara, aoMudar: (valor) => mudar(nome, valor) })

  function salvar(e) {
    e.preventDefault()
    const corpo = {
      falecidoNome: v.falecidoNome.trim(),
      falecidoCpf: digitos(v.falecidoCpf) || null,
      dataObito: v.dataObito,
      responsavelNome: v.responsavelNome.trim(),
      responsavelCpf: digitos(v.responsavelCpf),
      responsavelTelefone: digitos(v.responsavelTelefone),
      localSepultamento: v.localSepultamento.trim() || null,
      sepultamentoEm: paraIso(v.sepultamentoEm),
      observacoes: v.observacoes.trim() || null,
      servicoId: v.servicoId,
      formaPagamento: v.formaPagamento || null,
      ...(a ? { status: a.status } : {
        velorio: comVelorio ? { salaId: velorio.salaId, inicio: paraIso(velorio.inicio), fim: paraIso(velorio.fim) } : null,
      }),
    }
    enviar(async () => {
      const salvo = a
        ? await api(`/atendimentos/${a.id}`, { metodo: 'PUT', corpo })
        : await api('/atendimentos', { metodo: 'POST', corpo })
      navegar(`/atendimentos/${salvo.id}`, { replace: true, state: { aviso: a ? 'Alterações salvas.' : 'Atendimento registrado.' } })
    })
  }

  return (
    <form className="ficha" onSubmit={salvar} ref={form}>
      <title>{titulo}</title>
      <h1>{titulo}</h1>
      <fieldset>
        <legend>Falecido</legend>
        <Campo rotulo="Nome completo" required {...texto('falecidoNome')} />
        <div className="par">
          <Campo rotulo="Data do óbito" type="date" required max={diaLocal(new Date())} {...texto('dataObito')} />
          <CampoMascara rotulo="CPF" opcional {...mascarado('falecidoCpf', mascaraCpf)} />
        </div>
      </fieldset>
      <fieldset>
        <legend>Responsável</legend>
        <Campo rotulo="Nome completo" required {...texto('responsavelNome')} />
        <div className="par">
          <CampoMascara rotulo="CPF" required {...mascarado('responsavelCpf', mascaraCpf)} />
          <CampoMascara rotulo="Telefone com DDD" required {...mascarado('responsavelTelefone', mascaraTelefone)} />
        </div>
      </fieldset>
      <fieldset>
        <legend>Sepultamento</legend>
        <Campo rotulo="Local" opcional {...texto('localSepultamento')} />
        <div className="par">
          <Campo rotulo="Data e hora" opcional type="datetime-local" {...texto('sepultamentoEm')} />
        </div>
        <Campo rotulo="Observações" opcional como="textarea" rows={4} {...texto('observacoes')} />
      </fieldset>
      <fieldset>
        <legend>Serviço e pagamento</legend>
        <div className="par">
          <Campo rotulo="Serviço" como="select" required {...texto('servicoId')}
            dica={a?.servicoId && `Valor registrado: ${reais(a.valorCentavos)}. Só muda se você trocar o serviço.`}>
            <option value="" disabled>Escolha o serviço</option>
            {servicos.dados?.map((s) => <option key={s.id} value={s.id}>{s.nome}: {reais(s.valorCentavos)}</option>)}
          </Campo>
          <Campo rotulo="Forma de pagamento" opcional como="select" {...texto('formaPagamento')}>
            <option value="">A definir</option>
            {Object.entries(PAGAMENTO).map(([valor, nome]) => <option key={valor} value={valor}>{nome}</option>)}
          </Campo>
        </div>
        <Alerta erro={servicos.erro}>
          <button type="button" className="botao" onClick={servicos.recarregar}>Tentar de novo</button>
        </Alerta>
      </fieldset>
      {!a && (
        <fieldset>
          <legend>Velório <span className="fraco">(opcional)</span></legend>
          <p className="dica">Escolha o horário para ver quais salas estão livres. Também dá para marcar depois, na ficha.</p>
          <Horario v={velorio} aoMudar={setVelorio} obrigatorio={comVelorio} erro={erro} prefixo="velorio." />
        </fieldset>
      )}
      <Alerta erro={erro} />
      <div className="acoes">
        <button className="botao principal" disabled={enviando}>{enviando ? 'Salvando…' : a ? 'Salvar alterações' : 'Registrar atendimento'}</button>
        <button type="button" className="botao" onClick={voltar}>Voltar sem salvar</button>
      </div>
    </form>
  )
}
