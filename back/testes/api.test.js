import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, mock, test } from 'node:test';
import { conferirPapel, criarPool, emTransacao } from '../src/banco.js';
import { ambiente, config, CPF, dados, novaConta, OUTRO_CPF, pool, SENHA, SERVICO, subir, TELEFONE } from './apoio.js';

const SEM_LIMITE = { loginPorIp: 1000, loginPorConta: 1000, cadastroPorIp: 1000, codigoPorIp: 1000, codigoPorConta: 1000 };
const enviados = [];
const enviarCodigo = async (email) => { enviados.push(email); };
let api, a, b;

// Todo atendimento nasce com velório. Quando o teste não informa um, usa uma hora só dele, longe das datas dos testes.
let proximaHora = 24 * 365;
const pedirCom = (cookie, { servico, sala }) => (metodo, rota, corpo) => {
  if (corpo?.servicoId === SERVICO) corpo = { ...corpo, servicoId: servico.id };
  if (metodo === 'POST' && rota === '/atendimentos' && corpo && !('velorio' in corpo)) {
    corpo = { ...corpo, velorio: horario(sala.id, proximaHora, ++proximaHora) };
  }
  return api.chamar(metodo, rota, { cookie, corpo });
};

// Cada empresa de teste já nasce com sala, atendimento e velório.
async function criarEmpresa() {
  const conta = novaConta();
  const cadastro = await api.chamar('POST', '/auth/cadastro', { corpo: conta });
  assert.equal(cadastro.status, 201, cadastro.texto);
  const { corpo: servicos } = await api.chamar('GET', '/servicos', { cookie: cadastro.cookie });
  const sala = (await api.chamar('POST', '/salas', { cookie: cadastro.cookie, corpo: { nome: 'Sala 1' } })).corpo;
  const pedir = pedirCom(cadastro.cookie, { servico: servicos[0], sala });
  const criado = await pedir('POST', '/atendimentos', dados({ velorio: horario(sala.id, 8, 12) }));
  assert.equal(criado.status, 201, criado.texto);
  const atendimento = criado.corpo;
  return { conta, cadastro, usuario: cadastro.corpo, cookie: cadastro.cookie, pedir, sala, atendimento, servico: servicos[0] };
}
const hora = (h) => new Date(Date.UTC(2026, 4, 10, h)).toISOString();
const horario = (salaId, inicio, fim) => ({ salaId, inicio: hora(inicio), fim: hora(fim) });
const verErro = (resposta, status, codigo) => {
  assert.equal(resposta.status, status, resposta.texto);
  assert.equal(resposta.corpo.erro.codigo, codigo);
};

before(async () => {
  api = await subir({ limites: SEM_LIMITE, enviarCodigo });
  a = await criarEmpresa();
  b = await criarEmpresa();
});
after(async () => {
  await api.fechar();
  await pool.end();
});

test('cadastro e login: Usuario do contrato, cookie protegido e resposta sem cache', async () => {
  const { conta, cadastro } = a;
  assert.deepEqual(Object.keys(cadastro.corpo), ['id', 'nome', 'email', 'papel', 'funeraria']);
  assert.equal(cadastro.corpo.papel, 'dono');
  assert.equal(cadastro.corpo.funeraria.nome, conta.nomeFuneraria);
  assert.match(cadastro.setCookie, /HttpOnly/);
  assert.match(cadastro.setCookie, /SameSite=Strict/);
  assert.match(cadastro.setCookie, /Max-Age=28800/);
  assert.doesNotMatch(cadastro.setCookie, /Secure/);
  assert.equal(cadastro.headers.get('cache-control'), 'no-store');

  const login = await api.chamar('POST', '/auth/login', { corpo: { email: ` ${conta.email.toUpperCase()} `, senha: SENHA } });
  assert.equal(login.status, 200);
  assert.deepEqual(login.corpo, cadastro.corpo);
  assert.deepEqual((await api.chamar('GET', '/auth/eu', { cookie: login.cookie })).corpo, cadastro.corpo);
  verErro(await api.chamar('POST', '/auth/cadastro', { corpo: conta }), 409, 'email_em_uso');
});

test('produção: cookie Secure', async () => {
  const producao = await subir({ config: { ...config, producao: true }, limites: SEM_LIMITE, enviarCodigo });
  const { setCookie } = await producao.chamar('POST', '/auth/login', { corpo: { email: a.conta.email, senha: SENHA } });
  await producao.fechar();
  assert.match(setCookie, /; Secure/);
});

test('login: mesma resposta para e-mail inexistente e senha errada', async () => {
  const errada = await api.chamar('POST', '/auth/login', { corpo: { email: a.conta.email, senha: 'outra-senha-000' } });
  const inexistente = await api.chamar('POST', '/auth/login', { corpo: { email: novaConta().email, senha: SENHA } });
  verErro(errada, 401, 'credenciais_invalidas');
  assert.equal(inexistente.status, 401);
  assert.equal(inexistente.texto, errada.texto);
  assert.equal(errada.setCookie, null);
});

test('login revoga a sessão anterior e logout invalida o token', async () => {
  const corpo = { email: a.conta.email, senha: SENHA };
  const primeira = await api.chamar('POST', '/auth/login', { corpo });
  const segunda = await api.chamar('POST', '/auth/login', { corpo, cookie: primeira.cookie });
  assert.notEqual(primeira.cookie, segunda.cookie);
  verErro(await api.chamar('GET', '/auth/eu', { cookie: primeira.cookie }), 401, 'nao_autenticado');

  const logout = await api.chamar('POST', '/auth/logout', { cookie: segunda.cookie });
  assert.equal(logout.status, 204);
  assert.match(logout.setCookie, /^sessao=;/);
  verErro(await api.chamar('GET', '/auth/eu', { cookie: segunda.cookie }), 401, 'nao_autenticado');
  assert.equal((await api.chamar('POST', '/auth/logout')).status, 204);
});

const ID = randomUUID();
const PROTEGIDAS = [
  ['GET', '/auth/eu'], ['GET', '/salas'], ['POST', '/salas'], ['GET', '/atendimentos'], ['POST', '/atendimentos'],
  ['GET', `/atendimentos/${ID}`], ['PUT', `/atendimentos/${ID}`], ['PATCH', `/atendimentos/${ID}/documentos/${ID}`],
  ['PUT', `/atendimentos/${ID}/velorio`], ['GET', '/agenda'],
  ['GET', '/usuarios'], ['POST', '/usuarios'], ['PATCH', `/usuarios/${ID}`], ['GET', '/historico'],
  ['GET', '/disponibilidade'], ['GET', '/servicos'], ['POST', '/servicos'], ['PATCH', `/servicos/${ID}`], ['GET', '/valores'],
  ['PUT', `/atendimentos/${ID}/documentos/${ID}/arquivo`], ['GET', `/atendimentos/${ID}/documentos/${ID}/arquivo`],
];
test('sem login: todas as rotas protegidas respondem 401', async () => {
  for (const [metodo, rota] of PROTEGIDAS) {
    for (const cookie of [undefined, 'sessao=invalido', `sessao=${'A'.repeat(43)}`]) {
      verErro(await api.chamar(metodo, rota, { cookie }), 401, 'nao_autenticado');
    }
  }
});

test('origem errada ou ausente: toda rota que altera dados responde 403', async () => {
  const alteram = [...PROTEGIDAS.filter(([metodo]) => metodo !== 'GET'),
    ['POST', '/auth/cadastro'], ['POST', '/auth/login'], ['POST', '/auth/logout'],
    ['POST', '/auth/recuperar'], ['POST', '/auth/redefinir']];
  for (const [metodo, rota] of alteram) {
    for (const origem of ['https://malicioso.test', 'null', '']) {
      verErro(await api.chamar(metodo, rota, { cookie: a.cookie, origem }), 403, 'origem_invalida');
    }
  }
});

test('atendimento: criar, ler, alterar, listar e marcar documento', async () => {
  const criado = await a.pedir('POST', '/atendimentos', dados());
  assert.equal(criado.status, 201, criado.texto);
  const { id, documentos, criadoEm, atualizadoEm, velorio, ...resto } = criado.corpo;
  assert.equal(velorio.salaId, a.sala.id);
  assert.deepEqual(resto, { ...dados({ sepultamentoEm: '2026-03-01T13:00:00.000Z', servicoId: a.servico.id }), status: 'aberto',
    servicoNome: a.servico.nome, valorCentavos: a.servico.valorCentavos, criadoPorNome: 'Pessoa Teste' });
  assert.equal(documentos.length, 5);
  assert.ok(documentos.every((d) => d.arquivo === null && !d.entregue));
  assert.ok(Date.parse(criadoEm) && Date.parse(atualizadoEm));
  assert.deepEqual((await a.pedir('GET', `/atendimentos/${id}`)).corpo, criado.corpo);

  const documento = await a.pedir('PATCH', `/atendimentos/${id}/documentos/${documentos[0].id}`, { entregue: true });
  assert.deepEqual(documento.corpo, { ...documentos[0], entregue: true });

  // Opcionais ausentes valem como null; serviço e pagamento ausentes ficam como estavam.
  const { falecidoCpf, localSepultamento, sepultamentoEm, observacoes, formaPagamento, servicoId, ...minimo } = dados({ falecidoNome: ' Outro Nome ' });
  const alterado = await a.pedir('PUT', `/atendimentos/${id}`, { ...minimo, status: 'concluido' });
  assert.equal(alterado.status, 200, alterado.texto);
  assert.equal(alterado.corpo.falecidoNome, 'Outro Nome');
  assert.equal(alterado.corpo.falecidoCpf, null);
  assert.equal(alterado.corpo.sepultamentoEm, null);
  assert.equal(alterado.corpo.formaPagamento, 'pix');
  assert.equal(alterado.corpo.servicoId, a.servico.id);

  const lista = await a.pedir('GET', '/atendimentos?status=concluido');
  assert.deepEqual(lista.corpo, [{
    id, falecidoNome: 'Outro Nome', responsavelNome: minimo.responsavelNome, dataObito: '2026-02-28',
    status: 'concluido', criadoEm, documentosEntregues: 1, documentosTotal: 5,
    valorCentavos: a.servico.valorCentavos, criadoPorNome: 'Pessoa Teste',
  }]);
  // Mais recentes primeiro.
  assert.equal((await a.pedir('GET', '/atendimentos')).corpo[0].id, id);
});

test('velório: conflito, horário encostado, substituição e agenda', async () => {
  const { sala, pedir } = a;
  const { id } = (await pedir('POST', '/atendimentos', dados())).corpo;
  const rota = `/atendimentos/${id}/velorio`;
  verErro(await pedir('PUT', rota, horario(sala.id, 11, 14)), 409, 'conflito_horario');
  verErro(await pedir('PUT', rota, horario(sala.id, 14, 13)), 400, 'validacao');

  const criado = await pedir('PUT', rota, horario(sala.id, 12, 14));
  assert.equal(criado.status, 200, criado.texto);
  const { id: velorioId, ...resto } = criado.corpo;
  assert.deepEqual(resto, { salaId: sala.id, salaNome: 'Sala 1', inicio: hora(12), fim: hora(14) });
  const trocado = await pedir('PUT', rota, horario(sala.id, 13, 15));
  assert.deepEqual(trocado.corpo, { ...criado.corpo, inicio: hora(13), fim: hora(15) });
  verErro(await pedir('PUT', rota, horario(sala.id, 9, 10)), 409, 'conflito_horario');

  // O período 14h-20h cruza este velório (13h-15h) e não o das 8h às 12h.
  const agenda = await pedir('GET', `/agenda?inicio=${hora(14)}&fim=${hora(20)}`);
  assert.deepEqual(agenda.corpo, [{ id: velorioId, atendimentoId: id, falecidoNome: 'Falecido Teste',
    salaId: sala.id, salaNome: 'Sala 1', inicio: hora(13), fim: hora(15) }]);
  assert.equal((await pedir('GET', `/agenda?inicio=${hora(0)}&fim=${hora(23)}`)).corpo.length, 2);
});

test('velório: de várias reservas simultâneas da mesma sala, só uma vence', async () => {
  const { pedir } = a;
  const sala = (await pedir('POST', '/salas', { nome: `Sala ${randomUUID()}` })).corpo;
  const criados = await Promise.all(Array.from({ length: 6 }, () => pedir('POST', '/atendimentos', dados())));
  const respostas = await Promise.all(criados.map(({ corpo }) =>
    pedir('PUT', `/atendimentos/${corpo.id}/velorio`, horario(sala.id, 8, 12))));
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409, 409, 409, 409, 409]);
});

test('cancelar libera a sala, e cancelado não aceita velório', async () => {
  const { pedir } = a;
  const sala = (await pedir('POST', '/salas', { nome: `Sala ${randomUUID()}` })).corpo;
  const [um, dois] = [(await pedir('POST', '/atendimentos', dados())).corpo, (await pedir('POST', '/atendimentos', dados())).corpo];
  assert.equal((await pedir('PUT', `/atendimentos/${um.id}/velorio`, horario(sala.id, 8, 12))).status, 200);
  const cancelado = await pedir('PUT', `/atendimentos/${um.id}`, dados({ status: 'cancelado' }));
  assert.equal(cancelado.corpo.velorio, null);
  assert.equal((await pedir('PUT', `/atendimentos/${dois.id}/velorio`, horario(sala.id, 8, 12))).status, 200);
  verErro(await pedir('PUT', `/atendimentos/${um.id}/velorio`, horario(sala.id, 14, 16)), 400, 'validacao');
});

test('empresa A não lê nem altera nada da empresa B', async () => {
  const alheio = `/atendimentos/${b.atendimento.id}`;
  const documentoB = b.atendimento.documentos[0].id;
  const tentativas = [
    ['GET', alheio],
    ['PUT', alheio, dados({ status: 'cancelado' })],
    ['PATCH', `${alheio}/documentos/${documentoB}`, { entregue: true }],
    ['PATCH', `/atendimentos/${a.atendimento.id}/documentos/${documentoB}`, { entregue: true }],
    ['PUT', `${alheio}/velorio`, horario(a.sala.id, 18, 19)],
    ['PUT', `/atendimentos/${a.atendimento.id}/velorio`, horario(b.sala.id, 18, 19)],
    // Mesmo horário já ocupado em B: não pode responder "conflito", que revelaria a reserva.
    ['PUT', `/atendimentos/${a.atendimento.id}/velorio`, horario(b.sala.id, 8, 12)],
  ];
  const antes = (await b.pedir('GET', alheio)).corpo;
  for (const [metodo, rota, corpo] of tentativas) {
    const resposta = await a.pedir(metodo, rota, corpo);
    verErro(resposta, 404, 'nao_encontrado');
    // Idêntica à de um id que não existe.
    assert.equal(resposta.texto, (await a.pedir('GET', `/atendimentos/${randomUUID()}`)).texto);
  }
  assert.deepEqual((await b.pedir('GET', alheio)).corpo, antes);

  assert.ok(!(await a.pedir('GET', '/salas')).texto.includes(b.sala.id));
  assert.ok(!(await a.pedir('GET', '/atendimentos')).texto.includes(b.atendimento.id));
  const agendaB = await b.pedir('GET', `/agenda?inicio=${hora(0)}&fim=${hora(23)}`);
  assert.deepEqual(agendaB.corpo.map((item) => item.atendimentoId), [b.atendimento.id]);
  // O nome de sala é único por empresa: "Sala 1" existe nas duas.
  verErro(await a.pedir('POST', '/salas', { nome: 'Sala 1' }), 409, 'sala_em_uso');
});

test('entrada inválida e campos desconhecidos: 400 com o campo apontado', async () => {
  const id = a.atendimento.id;
  const doc = a.atendimento.documentos[0].id;
  const periodo = `inicio=${hora(0)}&fim=${hora(23)}`;
  const casos = [
    ['POST', '/auth/cadastro', { ...novaConta(), senha: 'x'.repeat(7) }, 'senha'],
    ['POST', '/auth/cadastro', { ...novaConta(), senha: 'x'.repeat(129) }, 'senha'],
    ['POST', '/auth/recuperar', { email: 'x' }, 'email'],
    ['POST', '/auth/recuperar', { email: a.conta.email, extra: 1 }, 'extra'],
    ['POST', '/auth/redefinir', { email: a.conta.email, codigo: '12345', senha: SENHA }, 'codigo'],
    ['POST', '/auth/redefinir', { email: a.conta.email, codigo: '123456', senha: 'curta' }, 'senha'],
    ['POST', '/usuarios', { nome: 'x', email: 'x@exemplo.test', senha: SENHA, papel: 'dono' }, 'papel'],
    ['PATCH', `/usuarios/${ID}`, { ativo: 'sim' }, 'ativo'],
    ['PATCH', '/usuarios/1', { ativo: true }, 'id'],
    ['GET', '/historico?antes=1', undefined, 'antes'],
    ['GET', '/historico?funerariaId=1', undefined, 'funerariaId'],
    ['POST', '/auth/cadastro', { ...novaConta(), email: 'invalido' }, 'email'],
    ['POST', '/auth/cadastro', { ...novaConta(), funerariaId: ID }, 'funerariaId'],
    ['POST', '/auth/login', { email: a.conta.email }, 'senha'],
    ['POST', '/auth/login', { email: a.conta.email, senha: SENHA, admin: true }, 'admin'],
    ['POST', '/auth/logout', { extra: 1 }, 'extra'],
    ['GET', '/auth/eu?extra=1', undefined, 'extra'],
    ['GET', '/salas?funerariaId=1', undefined, 'funerariaId'],
    ['POST', '/salas', { nome: '   ' }, 'nome'],
    ['POST', '/salas', { nome: 'a\0b' }, 'nome'],
    ['POST', '/salas', { nome: 'Sala', funeraria_id: ID }, 'funeraria_id'],
    ['POST', '/salas?extra=1', { nome: 'Sala' }, 'extra'],
    ['POST', '/salas', [], 'corpo'],
    ['GET', '/atendimentos?status=outro', undefined, 'status'],
    ['GET', '/atendimentos?status=aberto&status=cancelado', undefined, 'status'],
    ['GET', '/atendimentos?limite=9', undefined, 'limite'],
    ['POST', '/atendimentos', dados({ id: ID }), 'id'],
    ['POST', '/atendimentos', dados({ status: 'aberto' }), 'status'],
    ['POST', '/atendimentos', dados({ falecidoCpf: '52998224724' }), 'falecidoCpf'],
    ['POST', '/atendimentos', dados({ responsavelCpf: '11111111111' }), 'responsavelCpf'],
    ['POST', '/atendimentos', dados({ responsavelCpf: null }), 'responsavelCpf'],
    ['POST', '/atendimentos', dados({ responsavelTelefone: '(11) 98765-4321' }), 'responsavelTelefone'],
    ['POST', '/atendimentos', dados({ dataObito: '2026-02-30' }), 'dataObito'],
    ['POST', '/atendimentos', dados({ dataObito: '0000-01-01' }), 'dataObito'],
    ['POST', '/atendimentos', dados({ sepultamentoEm: '2026-03-01T10:00:00' }), 'sepultamentoEm'],
    ['POST', '/atendimentos', dados({ observacoes: 'x'.repeat(5001) }), 'observacoes'],
    ['POST', '/atendimentos', dados({ servicoId: null }), 'servicoId'],
    ['POST', '/atendimentos', dados({ formaPagamento: 'cheque' }), 'formaPagamento'],
    ['POST', '/atendimentos', dados({ formaPagamento: null }), 'formaPagamento'],
    ['POST', '/atendimentos', dados({ velorio: null }), 'velorio'],
    ['POST', '/atendimentos', dados({ valorCentavos: 1 }), 'valorCentavos'],
    ['POST', '/atendimentos', dados({ velorio: { salaId: a.sala.id, inicio: hora(1) } }), 'velorio.fim'],
    ['POST', '/servicos', { nome: 'x', valorCentavos: -1 }, 'valorCentavos'],
    ['POST', '/servicos', { nome: 'x', valorCentavos: 1.5 }, 'valorCentavos'],
    ['GET', '/valores?formaPagamento=cheque', undefined, 'formaPagamento'],
    ['GET', `/disponibilidade?inicio=${hora(5)}&fim=${hora(4)}`, undefined, 'fim'],
    ['PUT', `/atendimentos/${id}/documentos/${doc}/arquivo`, undefined, 'corpo'],
    ['GET', '/atendimentos/1', undefined, 'id'],
    ['GET', `/atendimentos/${id}?extra=1`, undefined, 'extra'],
    ['PUT', `/atendimentos/${id}`, dados(), 'status'],
    ['PUT', `/atendimentos/${id}`, dados({ status: 'aberto', criadoEm: hora(1) }), 'criadoEm'],
    ['PATCH', `/atendimentos/${id}/documentos/${doc}`, { entregue: 'sim' }, 'entregue'],
    ['PATCH', `/atendimentos/${id}/documentos/${doc}`, { entregue: true, nome: 'x' }, 'nome'],
    ['PATCH', `/atendimentos/${id}/documentos/1`, { entregue: true }, 'documentoId'],
    ['PUT', `/atendimentos/${id}/velorio`, { ...horario(a.sala.id, 1, 2), salaId: 'x' }, 'salaId'],
    ['PUT', `/atendimentos/${id}/velorio`, { ...horario(a.sala.id, 1, 2), extra: 1 }, 'extra'],
    ['PUT', `/atendimentos/${id}/velorio`, { ...horario(a.sala.id, 1, 2), fim: '2026-02-30T10:00:00Z' }, 'fim'],
    ['GET', '/agenda', undefined, 'inicio'],
    ['GET', `/agenda?${periodo}&extra=1`, undefined, 'extra'],
    ['GET', `/agenda?inicio=${hora(5)}&fim=${hora(4)}`, undefined, 'fim'],
    ['GET', `/agenda?inicio=${hora(0)}&fim=${hora(62 * 24 + 1)}`, undefined, 'fim'],
  ];
  for (const [metodo, rota, corpo, campo] of casos) {
    const resposta = await a.pedir(metodo, rota, corpo);
    verErro(resposta, 400, 'validacao');
    assert.ok(resposta.corpo.erro.campos[campo], `${metodo} ${rota}: esperava "${campo}" em ${resposta.texto}`);
  }
  assert.equal((await a.pedir('GET', `/agenda?inicio=${hora(0)}&fim=${hora(62 * 24)}`)).status, 200);
  verErro(await a.pedir('POST', '/salas', '{"nome":'), 400, 'validacao');
  verErro(await a.pedir('POST', '/salas', { nome: 'x'.repeat(60_000) }), 400, 'validacao');
  verErro(await a.pedir('GET', '/atendimentos/%E0%A4%A'), 400, 'validacao');
  verErro(await a.pedir('GET', '/inexistente'), 404, 'nao_encontrado');
});

test('cifra no banco: sem texto claro; valor trocado entre registros falha sem vazar nada', async () => {
  const outro = (await a.pedir('POST', '/atendimentos', dados())).corpo;
  const noBanco = (executar) => emTransacao(pool, { funeraria_id: a.usuario.funeraria.id, usuario_id: a.usuario.id, papel: 'dono' }, executar);
  const { rows: [linha] } = await noBanco((c) => c.query('select * from atendimentos where id = $1', [a.atendimento.id]));
  for (const valor of [CPF, OUTRO_CPF, TELEFONE]) assert.ok(!JSON.stringify(linha).includes(valor));
  assert.match(linha.falecido_cpf_cifrado, /^v1\./);

  await noBanco((c) => c.query('update atendimentos set falecido_cpf_cifrado = $1 where id = $2',
    [linha.falecido_cpf_cifrado, outro.id]));
  const log = mock.method(console, 'error', () => {});
  const resposta = await a.pedir('GET', `/atendimentos/${outro.id}`);
  log.mock.restore();
  verErro(resposta, 500, 'erro_interno');
  assert.equal(log.mock.callCount(), 1);
  const registrado = String(log.mock.calls[0].arguments);
  for (const valor of [CPF, OUTRO_CPF, TELEFONE, a.cookie, linha.falecido_cpf_cifrado]) {
    assert.ok(!registrado.includes(valor) && !resposta.texto.includes(valor));
  }
});

test('limite de tentativas por IP não é burlado por X-Forwarded-For', async () => {
  const limitada = await subir({ limites: { ...SEM_LIMITE, loginPorIp: 3, cadastroPorIp: 2 } });
  const log = mock.method(console, 'error', () => {}); // O express-rate-limit avisa do cabeçalho inesperado.
  try {
    for (const [rota, corpo, limite] of [['/auth/login', { email: 'x' }, 3], ['/auth/cadastro', {}, 2]]) {
      for (let i = 0; i <= limite; i++) {
        const resposta = await limitada.chamar('POST', rota, { corpo, cabecalhos: { 'x-forwarded-for': `203.0.113.${i}` } });
        verErro(resposta, ...(i < limite ? [400, 'validacao'] : [429, 'muitas_tentativas']));
      }
    }
  } finally {
    log.mock.restore();
    await limitada.fechar();
  }
});

test('limite de tentativas por conta: só erros contam e outra conta não é afetada', async () => {
  const limitada = await subir({ limites: { ...SEM_LIMITE, loginPorConta: 2 } });
  const entrar = ({ email }, senha) => limitada.chamar('POST', '/auth/login', { corpo: { email, senha } });
  try {
    for (let i = 0; i < 3; i++) assert.equal((await entrar(a.conta, SENHA)).status, 200);
    for (let i = 0; i < 2; i++) verErro(await entrar(a.conta, 'senha-errada-000'), 401, 'credenciais_invalidas');
    verErro(await entrar({ email: a.conta.email.toUpperCase() }, SENHA), 429, 'muitas_tentativas');
    assert.equal((await entrar(b.conta, SENHA)).status, 200);
  } finally {
    await limitada.fechar();
  }
});

async function criarFuncionario(empresa) {
  const { nomeFuneraria, ...corpo } = novaConta();
  const criado = await empresa.pedir('POST', '/usuarios', corpo);
  assert.equal(criado.status, 201, criado.texto);
  const { cookie } = await api.chamar('POST', '/auth/login', { corpo: { email: corpo.email, senha: SENHA } });
  return { ...criado.corpo, cookie, pedir: pedirCom(cookie, empresa) };
}

test('equipe: funcionário não vê equipe, histórico nem valores', async () => {
  const f = await criarFuncionario(a);
  assert.equal(f.papel, 'funcionario');
  assert.ok(!('senha_hash' in f));
  for (const [metodo, rota, corpo] of [['GET', '/usuarios'], ['POST', '/usuarios', novaConta()],
    ['PATCH', `/usuarios/${f.id}`, { ativo: true }], ['GET', '/historico'],
    ['GET', '/valores'], ['POST', '/servicos', { nome: 'x', valorCentavos: 1 }], ['PATCH', `/servicos/${a.servico.id}`, { valorCentavos: 1 }]]) {
    verErro(await f.pedir(metodo, rota, corpo), 403, 'sem_permissao');
  }
  verErro(await a.pedir('POST', '/usuarios', { nome: 'x', email: b.conta.email, senha: SENHA }), 409, 'email_em_uso');
});

test('equipe: desativar derruba a sessão na hora; dono e usuário de outra empresa não são alterados', async () => {
  const f = await criarFuncionario(a);
  verErro(await b.pedir('PATCH', `/usuarios/${f.id}`, { ativo: false }), 404, 'nao_encontrado');
  verErro(await a.pedir('PATCH', `/usuarios/${a.usuario.id}`, { ativo: false }), 404, 'nao_encontrado');
  assert.equal((await a.pedir('PATCH', `/usuarios/${f.id}`, { ativo: false })).corpo.ativo, false);
  verErro(await f.pedir('GET', '/salas'), 401, 'nao_autenticado');
  verErro(await api.chamar('POST', '/auth/login', { corpo: { email: f.email, senha: SENHA } }), 401, 'credenciais_invalidas');
  assert.ok(!(await b.pedir('GET', '/usuarios')).texto.includes(f.id));
});

test('histórico: mostra quem fez o quê, pagina sem repetir, filtra por pessoa e não mistura empresas', async () => {
  const c = await criarEmpresa();
  const f = await criarFuncionario(c);
  const doF = (await f.pedir('POST', '/atendimentos', dados())).corpo;
  const rota = `/atendimentos/${doF.id}`;
  await f.pedir('PATCH', `${rota}/documentos/${doF.documentos[0].id}`, { entregue: true });
  await f.pedir('PUT', rota, dados({ status: 'aberto' }));
  await f.pedir('PUT', rota, dados({ status: 'cancelado' }));
  const doFuncionario = (await c.pedir('GET', `/historico?usuarioId=${f.id}`)).corpo;
  assert.deepEqual(doFuncionario.itens.map((i) => i.acao), ['situacao_cancelado', 'alterar', 'entregar', 'agendar', 'criar']);
  assert.equal(doFuncionario.proximo, null);
  assert.equal(doFuncionario.itens[2].documentoNome, doF.documentos[0].nome);
  assert.equal(doFuncionario.itens[2].atendimentoId, doF.id);

  // O velório sai com o cancelamento, mas o registro continua ligado ao atendimento.
  await c.pedir('PUT', `/atendimentos/${c.atendimento.id}`, dados({ status: 'cancelado' }));
  const tudo = (await c.pedir('GET', '/historico')).corpo.itens;
  assert.equal(tudo.find((i) => i.acao === 'agendar').alvoNome, 'Falecido Teste');

  // Consultas ficam gravadas, mas não aparecem.
  await c.pedir('GET', rota);
  assert.deepEqual((await c.pedir('GET', '/historico')).corpo.itens, tudo);

  const doc = `/atendimentos/${c.atendimento.id}/documentos/${c.atendimento.documentos[0].id}`;
  for (let i = 0; i < 55; i++) await c.pedir('PATCH', doc, { entregue: i % 2 === 0 });
  const primeira = (await c.pedir('GET', '/historico')).corpo;
  const segunda = (await c.pedir('GET', `/historico?antes=${primeira.proximo}`)).corpo;
  assert.equal(primeira.itens.length, 50);
  assert.equal(segunda.proximo, null);
  assert.equal(new Set([...primeira.itens, ...segunda.itens].map((i) => i.id)).size, tudo.length + 55);

  const deB = (await b.pedir('GET', '/historico')).corpo.itens;
  assert.ok(deB.length && deB.every((i) => !tudo.some((x) => x.id === i.id)));
  assert.deepEqual((await b.pedir('GET', `/historico?antes=${primeira.proximo}`)).corpo.itens, []);
});

const PDF = Buffer.from('%PDF-1.4 conteudo ficticio');
const rotaArquivo = ({ id, documentos }, n = 0) => `/atendimentos/${id}/documentos/${documentos[n].id}/arquivo`;
const enviar = (quem, atendimento, bytes = PDF, nome = 'Certidão nº 1.pdf') => api.chamar('PUT', rotaArquivo(atendimento),
  { bytes, cookie: quem.cookie, cabecalhos: { 'content-type': 'application/octet-stream', 'x-nome-arquivo': encodeURIComponent(nome) } });

test('funcionários: um não vê nem altera nada do outro; o dono vê tudo', async () => {
  const c = await criarEmpresa();
  const [f, g] = [await criarFuncionario(c), await criarFuncionario(c)];
  const doF = (await f.pedir('POST', '/atendimentos', dados({ velorio: horario(c.sala.id, 14, 16) }))).corpo;
  assert.equal(doF.velorio.salaNome, 'Sala 1');
  assert.equal((await enviar(f, doF)).status, 200);
  const rota = `/atendimentos/${doF.id}`;
  for (const [metodo, caminho, corpo] of [
    ['GET', rota], ['PUT', rota, dados({ status: 'cancelado' })], ['PATCH', `${rota}/documentos/${doF.documentos[0].id}`, { entregue: true }],
    ['PUT', `${rota}/velorio`, horario(c.sala.id, 18, 19)],
    ['GET', rotaArquivo(doF)],
  ]) verErro(await g.pedir(metodo, caminho, corpo), 404, 'nao_encontrado');
  verErro(await enviar(g, doF), 404, 'nao_encontrado');

  const periodo = `inicio=${hora(0)}&fim=${hora(23)}`;
  for (const lista of ['/atendimentos', `/atendimentos?usuarioId=${f.id}`, `/agenda?${periodo}`]) {
    assert.deepEqual((await g.pedir('GET', lista)).corpo, [], lista);
  }
  assert.deepEqual((await f.pedir('GET', '/atendimentos')).corpo.map((i) => i.id), [doF.id]);
  assert.deepEqual((await f.pedir('GET', `/agenda?${periodo}`)).corpo.map((i) => i.atendimentoId), [doF.id]);
  assert.equal((await c.pedir('GET', '/atendimentos')).corpo.length, 2);
  assert.deepEqual((await c.pedir('GET', `/atendimentos?usuarioId=${f.id}`)).corpo.map((i) => i.id), [doF.id]);
  assert.equal((await c.pedir('GET', rota)).corpo.documentos[0].arquivo.enviadoPorNome, 'Pessoa Teste');
  assert.equal((await c.pedir('GET', rotaArquivo(doF))).status, 200);

  // Vendas por pessoa, na equipe e nos valores.
  const { corpo: equipe } = await c.pedir('GET', '/usuarios');
  const vendas = Object.fromEntries(equipe.map((u) => [u.id, [u.vendas, u.vendidoCentavos]]));
  assert.deepEqual(vendas, { [c.usuario.id]: [1, c.servico.valorCentavos], [f.id]: [1, c.servico.valorCentavos], [g.id]: [0, 0] });
  const { corpo: valores } = await c.pedir('GET', `/valores?usuarioId=${f.id}`);
  assert.deepEqual([valores.quantidade, valores.itens[0].id, valores.grupos[0].usuarioId], [1, doF.id, f.id]);
  await f.pedir('PUT', rota, dados({ status: 'cancelado' }));
  assert.equal((await c.pedir('GET', '/usuarios')).corpo.find((u) => u.id === f.id).vendidoCentavos, 0);
});

test('disponibilidade: avisa que a sala está ocupada por colega sem dizer por quem', async () => {
  const c = await criarEmpresa();
  const f = await criarFuncionario(c);
  const livre = (await c.pedir('POST', '/salas', { nome: 'Sala 2' })).corpo;
  const ver = (inicio, fim, extra = '') => f.pedir('GET', `/disponibilidade?inicio=${hora(inicio)}&fim=${hora(fim)}${extra}`);
  const resposta = await ver(11, 13);
  assert.deepEqual(resposta.corpo.map((s) => [s.nome, s.ocupada.length]), [['Sala 1', 1], ['Sala 2', 0]]);
  assert.equal(Date.parse(resposta.corpo[0].ocupada[0].fim), Date.parse(hora(12)));
  assert.ok(!resposta.texto.includes(c.atendimento.id) && !resposta.texto.includes('Falecido'));
  assert.equal((await ver(12, 13)).corpo[0].ocupada.length, 0);
  assert.equal((await ver(11, 13, `&atendimentoId=${c.atendimento.id}`)).corpo[0].ocupada.length, 0);

  // Sala ocupada: nem o velório nem o atendimento são gravados.
  verErro(await f.pedir('POST', '/atendimentos', dados({ velorio: horario(c.sala.id, 11, 13) })), 409, 'conflito_horario');
  assert.deepEqual((await f.pedir('GET', '/atendimentos')).corpo, []);
  assert.equal((await f.pedir('POST', '/atendimentos', dados({ velorio: horario(livre.id, 11, 13) }))).status, 201);
  assert.ok(!(await b.pedir('GET', `/disponibilidade?inicio=${hora(11)}&fim=${hora(13)}`)).texto.includes(livre.id));
});

test('documento: arquivo volta idêntico, troca o anterior, fica cifrado no banco e recusa tipo disfarçado', async () => {
  const atendimento = (await a.pedir('POST', '/atendimentos', dados())).corpo;
  const rota = rotaArquivo(atendimento);
  verErro(await a.pedir('GET', rota), 404, 'nao_encontrado');
  const enviado = await enviar(a, atendimento, PDF, 'C:\\pasta\\Certidão nº 1.pdf');
  assert.equal(enviado.status, 200, enviado.texto);
  assert.equal(enviado.corpo.entregue, true);
  assert.equal(enviado.corpo.arquivo.nome, 'Certidão nº 1.pdf');
  assert.equal(enviado.corpo.arquivo.tamanho, PDF.length);
  const aberto = await a.pedir('GET', rota);
  assert.deepEqual(aberto.conteudo, PDF);
  assert.equal(aberto.headers.get('content-type'), 'application/pdf');
  assert.equal(aberto.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(aberto.headers.get('cache-control'), 'no-store');

  const sessao = { funeraria_id: a.usuario.funeraria.id, usuario_id: a.usuario.id, papel: 'dono' };
  const noBanco = async () => (await emTransacao(pool, sessao, (c) =>
    c.query('select conteudo from arquivos where atendimento_id = $1', [atendimento.id]))).rows;
  assert.ok(!(await noBanco())[0].conteudo.includes('conteudo ficticio'));

  // Recusado, o arquivo anterior continua lá.
  verErro(await enviar(a, atendimento, Buffer.from('<script>alert(1)</script>'), 'foto.pdf'), 400, 'validacao');
  verErro(await enviar(a, atendimento, PDF, ''), 400, 'validacao');
  verErro(await enviar(a, atendimento, Buffer.concat([PDF, Buffer.alloc(10 * 1024 * 1024)])), 400, 'validacao');
  verErro(await enviar(b, atendimento), 404, 'nao_encontrado');
  verErro(await b.pedir('GET', rota), 404, 'nao_encontrado');
  // Documento de outro atendimento da mesma empresa.
  verErro(await enviar(a, { id: a.atendimento.id, documentos: atendimento.documentos }), 404, 'nao_encontrado');
  assert.deepEqual((await a.pedir('GET', rota)).conteudo, PDF);

  const novo = Buffer.from('%PDF-1.4 outro');
  assert.equal((await enviar(a, atendimento, novo, 'novo.pdf')).corpo.arquivo.nome, 'novo.pdf');
  assert.deepEqual((await a.pedir('GET', rota)).conteudo, novo);
  const { itens } = (await a.pedir('GET', '/historico')).corpo;
  assert.deepEqual(itens.slice(0, 2).map((i) => [i.acao, i.documentoNome, i.alvoNome]),
    ['trocar', 'enviar'].map((acao) => [acao, atendimento.documentos[0].nome, 'Falecido Teste']));

  const envios = await Promise.all(Array.from({ length: 6 }, () => enviar(a, atendimento)));
  assert.ok(envios.every((r) => r.status === 200));
  assert.equal((await noBanco()).length, 1);
  // Desmarcar não apaga o arquivo.
  const desmarcado = await a.pedir('PATCH', rota.replace('/arquivo', ''), { entregue: false });
  assert.deepEqual([desmarcado.corpo.entregue, desmarcado.corpo.arquivo.nome], [false, 'Certidão nº 1.pdf']);
});

test('valores: soma e filtra; preço novo não muda o que já foi registrado', async () => {
  const c = await criarEmpresa();
  const novo = (await c.pedir('POST', '/servicos', { nome: 'Flores', valorCentavos: 10_050 })).corpo;
  verErro(await c.pedir('POST', '/servicos', { nome: 'Flores', valorCentavos: 1 }), 409, 'servico_em_uso');
  const flores = (await c.pedir('POST', '/atendimentos', dados({ servicoId: novo.id, formaPagamento: 'cartao' }))).corpo;
  assert.equal(flores.valorCentavos, 10_050);
  await c.pedir('PATCH', `/servicos/${novo.id}`, { valorCentavos: 99_999 });
  const editado = await c.pedir('PUT', `/atendimentos/${flores.id}`, dados({ servicoId: novo.id, formaPagamento: null, status: 'aberto' }));
  assert.equal(editado.corpo.valorCentavos, 10_050);
  const { id: cancelado } = (await c.pedir('POST', '/atendimentos', dados())).corpo;
  await c.pedir('PUT', `/atendimentos/${cancelado}`, dados({ status: 'cancelado' }));

  // Registros de antes de o pagamento ser obrigatório.
  await emTransacao(pool, { funeraria_id: c.usuario.funeraria.id, usuario_id: c.usuario.id, papel: 'dono' },
    (cliente) => cliente.query('update atendimentos set forma_pagamento = null where id = $1', [flores.id]));
  const ver = async (filtro = '') => (await c.pedir('GET', `/valores${filtro}`)).corpo;
  const tudo = await ver();
  assert.deepEqual([tudo.quantidade, tudo.totalCentavos], [2, 10_050 + c.servico.valorCentavos]);
  assert.deepEqual(tudo.itens.map((i) => i.criadoPorNome), ['Pessoa Teste', 'Pessoa Teste']);
  assert.deepEqual(tudo.grupos.toSorted((x, y) => x.valorCentavos - y.valorCentavos), [
    { servicoId: novo.id, usuarioId: c.usuario.id, formaPagamento: null, quantidade: 1, valorCentavos: 10_050 },
    { servicoId: c.servico.id, usuarioId: c.usuario.id, formaPagamento: 'pix', quantidade: 1, valorCentavos: c.servico.valorCentavos },
  ].toSorted((x, y) => x.valorCentavos - y.valorCentavos));
  assert.deepEqual((await ver(`?servicoId=${novo.id}`)).itens.map((i) => i.id), [flores.id]);
  assert.deepEqual((await ver('?formaPagamento=indefinido')).itens.map((i) => i.id), [flores.id]);
  assert.deepEqual((await ver('?formaPagamento=pix')).itens.map((i) => i.id), [c.atendimento.id]);
  assert.deepEqual(await ver('?formaPagamento=boleto'), { quantidade: 0, totalCentavos: 0, grupos: [], itens: [] });
  const agora = Date.now();
  const entre = (de, ate) => ver(`?inicio=${new Date(agora + de).toISOString()}&fim=${new Date(agora + ate).toISOString()}`);
  assert.equal((await entre(-3_600_000, 3_600_000)).quantidade, 2);
  assert.equal((await entre(3_600_000, 7_200_000)).quantidade, 0);
  verErro(await c.pedir('POST', '/atendimentos', dados({ servicoId: b.servico.id })), 404, 'nao_encontrado');
  verErro(await b.pedir('PATCH', `/servicos/${novo.id}`, { valorCentavos: 1 }), 404, 'nao_encontrado');
});

test('recuperar senha: resposta igual sem conta, código de uso único e sessões antigas derrubadas', async () => {
  const c = await criarEmpresa();
  const { email } = c.conta;
  const recuperar = (corpo) => api.chamar('POST', '/auth/recuperar', { corpo });
  const redefinir = (codigo, senha, de = email) => api.chamar('POST', '/auth/redefinir', { corpo: { email: de, codigo, senha } });
  enviados.length = 0;

  const semConta = await recuperar({ email: novaConta().email });
  const comConta = await recuperar({ email: email.toUpperCase() });
  assert.deepEqual([semConta.status, semConta.texto], [comConta.status, comConta.texto]);
  assert.equal(comConta.status, 204);
  assert.equal(enviados.length, 1);
  const [{ para, codigo }] = enviados;
  assert.equal(para, email);
  assert.match(codigo, /^\d{6}$/);

  const errado = codigo === '000000' ? '000001' : '000000';
  verErro(await redefinir(errado, 'senha-nova-456'), 400, 'codigo_invalido');
  verErro(await redefinir(codigo, 'senha-nova-456', b.conta.email), 400, 'codigo_invalido');
  assert.equal((await redefinir(codigo, 'senha-nova-456')).status, 204);
  verErro(await redefinir(codigo, 'outra-senha-789'), 400, 'codigo_invalido');
  verErro(await c.pedir('GET', '/auth/eu'), 401, 'nao_autenticado');
  verErro(await api.chamar('POST', '/auth/login', { corpo: { email, senha: SENHA } }), 401, 'credenciais_invalidas');
  assert.equal((await api.chamar('POST', '/auth/login', { corpo: { email, senha: 'senha-nova-456' } })).status, 200);
});

test('recuperar senha: cinco erros anulam o código, há limite de pedidos e falha no envio não vaza dados', async () => {
  const c = await criarEmpresa();
  const { email } = c.conta;
  enviados.length = 0;
  await api.chamar('POST', '/auth/recuperar', { corpo: { email } });
  const [{ codigo }] = enviados;
  const errado = codigo === '000000' ? '000001' : '000000';
  for (const tentativa of [errado, errado, errado, errado, errado, codigo]) {
    verErro(await api.chamar('POST', '/auth/redefinir', { corpo: { email, codigo: tentativa, senha: 'senha-nova-456' } }), 400, 'codigo_invalido');
  }

  const log = mock.method(console, 'error', () => {});
  const limitada = await subir({ limites: { ...SEM_LIMITE, codigoPorConta: 1 },
    enviarCodigo: async ({ para, codigo: c6 }) => { throw Object.assign(new Error(`${para} ${c6}`), { code: 'EAUTH' }); } });
  try {
    assert.equal((await limitada.chamar('POST', '/auth/recuperar', { corpo: { email } })).status, 204);
    verErro(await limitada.chamar('POST', '/auth/recuperar', { corpo: { email } }), 429, 'muitas_tentativas');
    assert.deepEqual(log.mock.calls.map((x) => x.arguments), [['Falha ao enviar e-mail de recuperação:', 'EAUTH']]);
  } finally {
    log.mock.restore();
    await limitada.fechar();
  }
});

test('papel do banco: aceita o da API', () => conferirPapel(pool));

// Opcional, porque a senha do dono não fica no .env: defina TESTE_DONO_PGPASSWORD para rodar.
test('papel do banco: recusa o dono das tabelas', { skip: !process.env.TESTE_DONO_PGPASSWORD }, async () => {
  const dono = criarPool({ database: ambiente.PGDATABASE, user: 'funeraria_dono', password: process.env.TESTE_DONO_PGPASSWORD });
  try {
    await assert.rejects(conferirPapel(dono), /ignora o isolamento/);
  } finally {
    await dono.end();
  }
});
