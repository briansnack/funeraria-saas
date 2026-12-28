process.env.TZ = 'America/Sao_Paulo'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as f from './formato.js'

test('máscaras parciais, completas e coladas', () => {
  assert.equal(f.mascaraCpf('123'), '123')
  assert.equal(f.mascaraCpf('1234'), '123.4')
  assert.equal(f.mascaraCpf('52998224725999'), '529.982.247-25')
  assert.equal(f.mascaraTelefone('1133334444'), '(11) 3333-4444')
  assert.equal(f.mascaraTelefone('+55 (11) 98765-4321'), '(11) 98765-4321')
  assert.equal(f.mascaraTelefone('55999998888'), '(55) 99999-8888')
  assert.equal(f.mascaraTelefone(f.mascaraTelefone('119')), '(11) 9')
})

test('datas não mudam de dia por causa do fuso', () => {
  assert.equal(f.dataPura('2026-12-01'), '01/12/2026')
  assert.equal(f.paraIso('2026-12-01T22:30'), '2026-12-02T01:30:00.000Z')
  assert.equal(f.paraLocal('2026-12-02T01:30:00Z'), '2026-12-01T22:30')
  assert.equal(f.paraIso(''), null)
})

test('semana começa na segunda, inclusive a partir do domingo', () => {
  assert.equal(f.diaLocal(f.segundaFeira(new Date(2026, 11, 27))), '2026-12-21')
  assert.equal(f.diaLocal(f.segundaFeira(new Date(2026, 11, 28))), '2026-12-28')
})

test('velório que atravessa a noite aparece nos dois dias', () => {
  const v = { inicio: f.paraIso('2026-12-28T20:00'), fim: f.paraIso('2026-12-29T08:00') }
  assert.match(f.trechoNoDia(v, new Date(2026, 11, 28)), /^20:00 até ter\.? 08:00$/)
  assert.match(f.trechoNoDia(v, new Date(2026, 11, 29)), /^desde seg\.? 20:00 até 08:00$/)
  assert.equal(f.trechoNoDia(v, new Date(2026, 11, 30)), null)
  const ateMeiaNoite = { ...v, fim: f.paraIso('2026-12-29T00:00') }
  assert.equal(f.trechoNoDia(ateMeiaNoite, new Date(2026, 11, 29)), null)
  assert.equal(f.trechoNoDia(ateMeiaNoite, new Date(2026, 11, 28)), '20:00 até 00:00')
})

test('histórico: frase da ação, da situação e de ação desconhecida', () => {
  const frase = (acao, entidade) => f.descreverAcao({ acao, entidade, alvoNome: 'X' })
  assert.deepEqual(frase('login', 'usuario'), { texto: 'entrou no sistema', documento: undefined, alvo: null })
  assert.equal(frase('situacao_concluido', 'atendimento').texto, 'mudou para “Concluído” o atendimento de')
  assert.equal(frase('nova', 'sala').texto, 'nova (sala)')
})

test('dinheiro: lê o que a pessoa digita e recusa o que não é valor', () => {
  for (const [texto, centavos] of [['2.500,00', 250000], ['2500', 250000], ['R$ 1.234.567,89', 123456789], ['0,5', 50], ['19,99', 1999]]) {
    assert.equal(f.lerReais(texto), centavos, texto)
    assert.equal(f.lerReais(f.paraCampoReais(centavos)), centavos)
  }
  for (const texto of ['', 'abc', '2.50', '1,234', '-5', '2.500.00']) assert.equal(f.lerReais(texto), null, texto)
  assert.equal(f.reais(null), 'Não definido')
})
