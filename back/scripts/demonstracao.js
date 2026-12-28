// Cria uma funerária fictícia com equipe, atendimentos, velórios e histórico de 60 dias.
// Roda como dono do banco, porque a API não pode escolher as datas de criação dos registros.
import { randomInt, randomUUID } from 'node:crypto';
import pg from 'pg';
import { criarCifra } from '../src/cifra.js';
import { gerarHash } from '../src/senha.js';
import { pdfTeste } from './pdf-teste.js';

// Senha pública, válida só para estas contas fictícias.
const SENHA = 'demonstracao';
const EQUIPE = [
  ['Helena Duarte', 'dono@demo.test', 'dono', true],
  ['Rafael Nogueira', 'rafael@demo.test', 'funcionario', true],
  ['Camila Prado', 'camila@demo.test', 'funcionario', true],
  ['Tiago Menezes', 'tiago@demo.test', 'funcionario', true],
  ['Lúcia Farias', 'lucia@demo.test', 'funcionario', false],
];
const SALAS = ['Capela Principal', 'Sala Ipê', 'Sala Jasmim', 'Sala Lírio'];
const NOMES = ['Antônio', 'Benedita', 'Carlos', 'Dalva', 'Eduardo', 'Francisca', 'Geraldo', 'Iracema', 'João', 'Lourdes',
  'Manoel', 'Neusa', 'Osvaldo', 'Palmira', 'Raimundo', 'Sebastiana', 'Terezinha', 'Valdir', 'Zélia', 'Nair'];
const SOBRENOMES = ['Almeida', 'Barbosa', 'Cardoso', 'Dias', 'Esteves', 'Fonseca', 'Gomes', 'Lima', 'Moreira', 'Novaes',
  'Pacheco', 'Queiroz', 'Ribeiro', 'Santana', 'Teixeira', 'Vasconcelos'];
const LOCAIS = ['Cemitério Municipal', 'Cemitério da Saudade', 'Cemitério Parque das Flores', 'Crematório Vale Verde'];
const OBSERVACOES = [null, null, 'Família pediu flores brancas.', 'Aguardar parentes que vêm de outra cidade.',
  'Cerimônia religiosa uma hora antes do sepultamento.', 'Família prefere contato por mensagem.'];

const PAGAMENTOS = ['pix', 'pix', 'cartao', 'boleto'];

const HORA = 3_600_000;
const sortear = (lista) => lista[randomInt(lista.length)];
const emHoras = (data, minimo, maximo) => new Date(+data + (minimo * 60 + randomInt((maximo - minimo) * 60)) * 60_000);
const nome = () => `${sortear(NOMES)} ${sortear(SOBRENOMES)} ${sortear(SOBRENOMES)}`;

function cpf() {
  const n = Array.from({ length: 9 }, () => randomInt(10));
  for (const tamanho of [9, 10]) {
    const soma = n.slice(0, tamanho).reduce((total, d, i) => total + d * (tamanho + 1 - i), 0);
    n.push(((soma * 10) % 11) % 10);
  }
  return n.join('');
}

async function criar(cliente, cifra) {
  const agora = new Date();
  const inicio = new Date(+agora - 60 * 24 * HORA);
  const funerariaId = randomUUID();
  await cliente.query('insert into funerarias (id, nome, criado_em) values ($1, $2, $3)', [funerariaId, 'Funerária Demonstração', inicio]);

  const registros = [];
  // Nada no histórico pode ter acontecido no futuro.
  const registrar = (quem, acao, entidade, entidadeId, quando) => {
    if (quando <= agora) registros.push([quem, acao, entidade, entidadeId, quando]);
  };

  const hash = await gerarHash(SENHA);
  const pessoas = [];
  for (const [i, [nomePessoa, email, papel, ativo]] of EQUIPE.entries()) {
    const id = randomUUID();
    const quando = new Date(+inicio + i * HORA / 4);
    await cliente.query(
      'insert into usuarios (id, funeraria_id, nome, email, senha_hash, papel, ativo, criado_em) values ($1, $2, $3, $4, $5, $6, $7, $8)',
      [id, funerariaId, nomePessoa, email, hash, papel, ativo, quando]);
    pessoas.push({ id, ativo });
    registrar(pessoas[0].id, i ? 'criar' : 'cadastro', 'usuario', id, quando);
  }
  const saida = new Date(+agora - 20 * 24 * HORA);
  registrar(pessoas[0].id, 'desativar', 'usuario', pessoas[4].id, saida);

  // Criados por um gatilho junto com a funerária.
  const { rows: servicos } = await cliente.query('select id from servicos where funeraria_id = $1', [funerariaId]);

  const salas = [];
  for (const [i, nomeSala] of SALAS.entries()) {
    const { rows } = await cliente.query('insert into salas (funeraria_id, nome) values ($1, $2) returning id', [funerariaId, nomeSala]);
    salas.push({ id: rows[0].id, livreEm: 0 });
    registrar(pessoas[0].id, 'criar', 'sala', rows[0].id, new Date(+inicio + (2 + i / 10) * HORA));
  }

  // Um turno por dia: cada pessoa entra de manhã e sai no fim da tarde.
  for (let dia = new Date(+inicio + 24 * HORA); dia <= agora; dia = new Date(+dia + 24 * HORA)) {
    const manha = new Date(dia).setHours(7, 0, 0, 0);
    for (const pessoa of pessoas) {
      if (!pessoa.ativo && dia > saida) continue;
      registrar(pessoa.id, 'login', 'usuario', pessoa.id, emHoras(manha, 0, 2));
      registrar(pessoa.id, 'logout', 'usuario', pessoa.id, emHoras(manha, 10, 12));
    }
  }

  let atendimentos = 0, velorios = 0;
  // Dois a três atendimentos por dia, até agora há pouco.
  for (let criado = new Date(+inicio + 26 * HORA); criado < agora; criado = emHoras(criado, 4, 14)) {
    const id = randomUUID();
    const dias = (agora - criado) / (24 * HORA);
    const status = randomInt(12) === 0 ? 'cancelado' : dias > 3 ? 'concluido' : dias > 0.5 ? 'em_andamento' : 'aberto';
    const quem = sortear(pessoas.slice(1).filter((p) => p.ativo || criado < saida)).id;
    const cifrar = (valor, campo) => cifra.cifrar(valor, { funerariaId, id, campo });

    // A primeira sala que vaga; se todas estiverem ocupadas, o velório espera duas horas de limpeza.
    const sala = salas.reduce((a, b) => (b.livreEm < a.livreEm ? b : a));
    const desejado = emHoras(criado, 5, dias < 2 ? 60 : 16);
    const comeca = new Date(Math.ceil(Math.max(+desejado, sala.livreEm + 2 * HORA) / HORA) * HORA);
    const termina = new Date(+comeca + (6 + randomInt(11)) * HORA);

    await cliente.query(`
      insert into atendimentos (id, funeraria_id, falecido_nome, falecido_cpf_cifrado, data_obito, responsavel_nome,
        responsavel_cpf_cifrado, responsavel_telefone_cifrado, local_sepultamento, sepultamento_em, observacoes, status, criado_em, atualizado_em, criado_por, servico_id, forma_pagamento)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13, $14, $15, $16)`,
    [id, funerariaId, nome(), cifrar(cpf(), 'falecidoCpf'), new Date(+criado - 3 * HORA).toLocaleDateString('en-CA'), nome(),
      cifrar(cpf(), 'responsavelCpf'), cifrar(`119${String(randomInt(1e8)).padStart(8, '0')}`, 'responsavelTelefone'),
      sortear(LOCAIS), new Date(+termina + HORA), sortear(OBSERVACOES), status, criado, quem, sortear(servicos).id, sortear(PAGAMENTOS)]);
    atendimentos++;
    registrar(quem, 'criar', 'atendimento', id, criado);
    registrar(quem, 'agendar', 'velorio', id, emHoras(criado, 0, 1));

    if (status !== 'cancelado') {
      await cliente.query('insert into velorios (funeraria_id, atendimento_id, sala_id, inicio, fim) values ($1, $2, $3, $4, $5)',
        [funerariaId, id, sala.id, comeca, termina]);
      sala.livreEm = +termina;
      velorios++;
    }

    const { rows: documentos } = await cliente.query('select id from documentos where atendimento_id = $1', [id]);
    const entregues = documentos.slice(0, status === 'concluido' ? 5 : status === 'aberto' ? randomInt(2) : 1 + randomInt(4));
    for (const documento of entregues) {
      const quando = emHoras(criado, 1, 20);
      if (quando > agora) continue;
      await cliente.query('update documentos set entregue = true where id = $1', [documento.id]);
      registrar(quem, 'entregar', 'documento', documento.id, quando);
    }
    registrar(pessoas[0].id, 'visualizar', 'atendimento', id, emHoras(criado, 2, 12));
    if (randomInt(3) === 0) registrar(quem, 'alterar', 'atendimento', id, emHoras(criado, 1, 6));
    if (status === 'cancelado') registrar(quem, 'situacao_cancelado', 'atendimento', id, emHoras(criado, 1, 5));
    else if (status !== 'aberto') registrar(quem, 'situacao_em_andamento', 'atendimento', id, emHoras(criado, 2, 8));
    if (status === 'concluido') registrar(quem, 'situacao_concluido', 'atendimento', id, new Date(+termina + 3 * HORA));
  }

  const coluna = (i) => registros.map((r) => r[i]);
  await cliente.query(`
    insert into auditoria (funeraria_id, usuario_id, acao, entidade, entidade_id, criado_em)
    select $1, * from unnest($2::uuid[], $3::text[], $4::text[], $5::uuid[], $6::timestamptz[])`,
  [funerariaId, coluna(0), coluna(1), coluna(2), coluna(3), coluna(4)]);
  return { atendimentos, velorios, registros: registros.length, pdfs: await anexarPdfs(cliente, cifra, funerariaId) };
}

// Um PDF fictício para cada documento marcado como entregue que ainda não tem arquivo.
async function anexarPdfs(cliente, cifra, funerariaId) {
  const { rows } = await cliente.query(`
    select d.id, d.nome, a.id as atendimento, a.falecido_nome, a.responsavel_nome, a.data_obito::text, a.criado_por,
           least(a.criado_em + interval '2 hours', now()) as quando
    from documentos d join atendimentos a on a.id = d.atendimento_id
    where d.funeraria_id = $1 and d.entregue and not exists (select from arquivos f where f.documento_id = d.id)`, [funerariaId]);
  for (const d of rows) {
    const id = randomUUID();
    const pdf = pdfTeste(d.nome, [`Falecido: ${d.falecido_nome}`, `Data do óbito: ${d.data_obito.split('-').reverse().join('/')}`,
      `Responsável: ${d.responsavel_nome}`, 'Emitido por: Funerária Demonstração']);
    await cliente.query(`
      insert into arquivos (id, funeraria_id, atendimento_id, documento_id, nome, tipo, tamanho, conteudo, enviado_por, criado_em)
      values ($1, $2, $3, $4, $5, 'application/pdf', $6, $7, $8, $9)`,
    [id, funerariaId, d.atendimento, d.id, `${d.nome}.pdf`, pdf.length,
      cifra.cifrarBytes(pdf, { funerariaId, id, campo: 'arquivo' }), d.criado_por, d.quando]);
  }
  return rows.length;
}

// Demonstração criada antes de serviço e pagamento serem obrigatórios: sorteia só o que falta.
async function completar(cliente, cifra, funerariaId) {
  const { rows: servicos } = await cliente.query('select id from servicos where funeraria_id = $1', [funerariaId]);
  const { rows } = await cliente.query('select id from atendimentos where funeraria_id = $1 and (servico_id is null or forma_pagamento is null)', [funerariaId]);
  // Sem o gatilho, para a data da última alteração não virar hoje.
  await cliente.query('alter table atendimentos disable trigger marcar_atualizacao');
  for (const { id } of rows) {
    await cliente.query('update atendimentos set servico_id = coalesce(servico_id, $2), forma_pagamento = coalesce(forma_pagamento, $3) where id = $1',
      [id, sortear(servicos).id, sortear(PAGAMENTOS)]);
  }
  await cliente.query('alter table atendimentos enable trigger marcar_atualizacao');
  return { atendimentos: rows.length, pdfs: await anexarPdfs(cliente, cifra, funerariaId) };
}

async function executar() {
  // Contas de senha conhecida não podem existir em um servidor real.
  if (process.env.NODE_ENV !== 'development') throw new Error('Só roda com NODE_ENV=development.');
  const chave = Buffer.from(process.env.CHAVE_CIFRA ?? '', 'base64');
  if (chave.length !== 32 || !process.env.PGPASSWORD) throw new Error('Preencha back/.env e back/.env.migracao.');

  const cliente = new pg.Client({ connectionTimeoutMillis: 5000 });
  await cliente.connect();
  try {
    const { rows: [existente] } = await cliente.query('select funeraria_id from usuarios where email = $1', [EQUIPE[0][1]]);
    await cliente.query('begin');
    if (existente) {
      const completados = await completar(cliente, criarCifra(chave), existente.funeraria_id);
      await cliente.query('commit');
      console.log(`A funerária de demonstração já existe. Atendimentos que ganharam serviço ou pagamento: ${completados.atendimentos}. PDFs de teste anexados: ${completados.pdfs}.`);
      return;
    }
    const total = await criar(cliente, criarCifra(chave));
    await cliente.query('commit');
    console.log(`Criados: ${EQUIPE.length} usuários, ${total.atendimentos} atendimentos, ${total.velorios} velórios, ${total.pdfs} PDFs de teste e ${total.registros} registros no histórico.`);
    console.log(`Entre como ${EQUIPE[0][1]} (dono) ou ${EQUIPE[1][1]} (funcionário). Senha: ${SENHA}`);
  } finally {
    await cliente.end(); // Se algo falhou no meio, encerrar a conexão desfaz tudo.
  }
}

executar().catch((erro) => {
  console.error('Demonstração não criada:', erro.message || erro.code);
  process.exitCode = 1;
});
