# Contrato do sistema

Fonte única para banco, back e front. Login, recuperação de senha, equipe, histórico, atendimentos, arquivos, checklist de documentos, salas, agenda de velórios e valores.

## Banco

Papéis: `funeraria_dono` (dono das tabelas, roda migrações) e `funeraria_app` (usado pela API, sujeito a RLS). Banco: `funeraria`.
Ids são `uuid` com `gen_random_uuid()`; datas com hora são `timestamptz`.

| Tabela | Colunas principais |
|---|---|
| funerarias | id, nome, criado_em |
| usuarios | id, funeraria_id, nome, email (minúsculo, único no sistema), senha_hash, papel (`dono` ou `funcionario`), ativo, criado_em |
| sessoes | token_hash bytea PK (SHA-256), usuario_id, funeraria_id, expira_em, criado_em |
| recuperacoes | usuario_id PK, funeraria_id, codigo_hash bytea (HMAC-SHA256), expira_em, tentativas |
| salas | id, funeraria_id, nome (único por funerária) |
| atendimentos | id, funeraria_id, falecido_nome, falecido_cpf_cifrado, data_obito date, responsavel_nome, responsavel_cpf_cifrado, responsavel_telefone_cifrado, local_sepultamento, sepultamento_em, observacoes, status, criado_por, servico_id, valor_centavos, forma_pagamento (`pix`, `cartao`, `boleto` ou nulo), criado_em, atualizado_em |
| servicos | id, funeraria_id, nome (único por funerária), valor_centavos; toda funerária nasce com quatro de exemplo |
| arquivos | id, funeraria_id, atendimento_id, documento_id (único: no máximo um arquivo por documento), nome, tipo, tamanho, conteudo bytea (cifrado pela API), enviado_por, criado_em |
| documentos | id, funeraria_id, atendimento_id, nome, entregue |
| velorios | id, funeraria_id, atendimento_id (único), sala_id, inicio, fim |
| auditoria | id, funeraria_id, usuario_id, acao, entidade, entidade_id, criado_em (sem alteração nem exclusão; sem dado pessoal) |

Na auditoria, `entidade_id` de velório é o id do atendimento; registros antigos têm o id do velório. Mudança de situação usa a ação `situacao_<status>`.

Colunas `*_cifrado` são `text`, já cifradas pela API. Só `falecido_cpf_cifrado`, `local_sepultamento`, `sepultamento_em` e `observacoes` aceitam nulo em atendimentos.
Status: `aberto`, `em_andamento`, `concluido`, `cancelado`.
Velórios na mesma sala não se sobrepõem: exclusão com `tstzrange(inicio, fim, '[)')`, nome `velorios_sem_conflito`.
Ao criar atendimento, um gatilho insere os documentos: Declaração de óbito, Certidão de óbito, Documento do falecido, Documento do responsável, Autorização de sepultamento.

`valor_centavos` é copiado de `servicos` por um gatilho quando o serviço é escolhido ou trocado; a API não tem permissão para escrever nele. `servico_id` só é nulo em atendimentos anteriores à migração 003.

RLS usa três valores que a API define com `set_config(..., true)` dentro da transação, a partir da sessão:
- `app.funeraria_id`: vazio ou ausente não enxerga nada.
- `app.papel` e `app.usuario_id`: `dono` enxerga todos os atendimentos; qualquer outro papel, só aqueles em que é `criado_por`. Documentos, velórios e arquivos seguem o atendimento. Só o dono lê a auditoria e escreve em `servicos`.

`horarios_ocupados(p_inicio, p_fim, p_ignorar uuid)` → `sala_id, inicio, fim` das reservas da empresa toda, sem dizer de qual atendimento.

Funções `SECURITY DEFINER`, para o que acontece antes de conhecer a empresa. `funeraria_app` não acessa `sessoes` diretamente nem lê `senha_hash`:
- `criar_conta(p_funeraria text, p_nome text, p_email text, p_senha_hash text)` → `usuario_id, funeraria_id`
- `buscar_login(p_email text)` → `usuario_id, funeraria_id, senha_hash`
- `criar_sessao(p_usuario_id uuid, p_token_hash bytea, p_expira_em timestamptz)` → void; também remove sessões vencidas
- `buscar_sessao(p_token_hash bytea)` → `usuario_id, funeraria_id, nome, email, papel, funeraria_nome` (só se não venceu e o usuário está ativo)
- `encerrar_sessao(p_token_hash bytea)` → void
- `criar_recuperacao(p_email text, p_codigo_hash bytea, p_expira_em timestamptz)` → `nome` (nenhuma linha se não há conta ativa); substitui o código anterior
- `redefinir_senha(p_email text, p_codigo_hash bytea, p_senha_hash text)` → boolean; até 5 tentativas por código; se der certo, encerra as sessões da pessoa

## API

Base `/api`, JSON em camelCase, instantes em ISO 8601 com fuso e `dataObito` em `AAAA-MM-DD`. Sessão no cookie `sessao`, 8 horas.
Erro: `{ "erro": { "codigo": "...", "mensagem": "...", "campos": { "email": "..." } } }` (`campos` só na validação).
Códigos: 400 `validacao` ou `codigo_invalido`, 401 `nao_autenticado` ou `credenciais_invalidas`, 403 `origem_invalida` ou `sem_permissao`, 404 `nao_encontrado`, 409 `email_em_uso`, `sala_em_uso` ou `servico_em_uso` (nome repetido), `conflito_horario`, 429 `muitas_tentativas`, 500 `erro_interno`.

| Rota | Entrada | Saída |
|---|---|---|
| POST /auth/cadastro | nomeFuneraria, nome, email, senha (8 a 128) | 201 Usuario e cookie |
| POST /auth/login | email, senha | 200 Usuario e cookie |
| POST /auth/logout | | 204 |
| POST /auth/recuperar | email | 204, exista ou não a conta; envia código de 6 números, válido por 15 minutos |
| POST /auth/redefinir | email, codigo, senha | 204 |
| GET /auth/eu | | Usuario |
| GET /usuarios (dono) | | Pessoa[], por nome |
| POST /usuarios (dono) | nome, email, senha | 201 Pessoa, sempre `funcionario` |
| PATCH /usuarios/:id (dono) | ativo | Pessoa; só funcionários |
| GET /historico (dono) | ?usuarioId&antes | `{ itens: Registro[], proximo }`, 50 por vez, mais recentes primeiro; `proximo` vai em `antes`. Entradas, saídas e consultas são gravadas, mas não vêm na lista |
| GET /salas | | Sala[] |
| POST /salas | nome | 201 Sala |
| GET /disponibilidade | ?inicio&fim&atendimentoId | `{ id, nome, ocupada: [{ inicio, fim }] }[]`, uma linha por sala; `atendimentoId` ignora o próprio velório ao remarcar |
| GET /servicos | | Servico[], por nome |
| POST /servicos (dono) | nome, valorCentavos | 201 Servico |
| PATCH /servicos/:id (dono) | valorCentavos | Servico; não muda atendimentos já registrados |
| GET /valores (dono) | ?servicoId&formaPagamento&usuarioId&inicio&fim | `{ quantidade, totalCentavos, grupos: { servicoId, usuarioId, formaPagamento, quantidade, valorCentavos }[], itens: Valor[] }`, sem cancelados; total e grupos cobrem o filtro inteiro e a lista vai até 200. `formaPagamento` aceita também `indefinido` |
| GET /atendimentos | ?status&usuarioId | Resumo[], mais recentes primeiro, até 200 |
| POST /atendimentos | DadosAtendimento e velorio (salaId, inicio, fim) | 201 Atendimento |
| GET /atendimentos/:id | | Atendimento |
| PUT /atendimentos/:id | DadosAtendimento e status | Atendimento |
| PATCH /atendimentos/:id/documentos/:documentoId | entregue | Documento |
| PUT /atendimentos/:id/velorio | salaId, inicio, fim | Velorio (cria ou substitui) |
| PUT /atendimentos/:id/documentos/:documentoId/arquivo | bytes em `application/octet-stream`, nome em `X-Nome-Arquivo` (codificado como URI) | Documento, já entregue; PDF, JPG, PNG ou WebP até 10 MB. Substitui o arquivo anterior |
| GET /atendimentos/:id/documentos/:documentoId/arquivo | | o conteúdo do arquivo |
| GET /agenda | ?inicio&fim (máximo 62 dias) | ItemAgenda[] que cruzam o período, por início |

- Usuario: `{ id, nome, email, papel, funeraria: { id, nome } }`
- Pessoa: `{ id, nome, email, papel, ativo, criadoEm, vendas, vendidoCentavos }`, sem contar cancelados
- Registro: `{ id, criadoEm, usuarioNome, acao, entidade, atendimentoId, alvoNome, documentoNome }`
- Sala: `{ id, nome }`
- DadosAtendimento: falecidoNome, falecidoCpf?, dataObito, responsavelNome, responsavelCpf, responsavelTelefone, localSepultamento?, sepultamentoEm?, observacoes?, servicoId, formaPagamento. No PUT, `servicoId` e `formaPagamento` nulos mantêm os atuais. Opcional vazio vai como `null`. CPF com 11 dígitos válidos e telefone com 10 ou 11 dígitos, sem pontuação.
- Resumo: `{ id, falecidoNome, responsavelNome, dataObito, status, criadoEm, valorCentavos, criadoPorNome, documentosEntregues, documentosTotal }`
- Atendimento: id, DadosAtendimento, status, criadoEm, atualizadoEm, servicoNome, valorCentavos, criadoPorNome, `documentos: Documento[]`, `velorio: Velorio | null`
- Servico: `{ id, nome, valorCentavos }`
- Valor: `{ id, criadoEm, falecidoNome, criadoPorNome, servicoNome, formaPagamento, valorCentavos }`
- Documento: `{ id, nome, entregue, arquivo: { nome, tamanho, enviadoPorNome, criadoEm } | null }`
- Velorio: `{ id, salaId, salaNome, inicio, fim }`
- ItemAgenda: `{ id, atendimentoId, falecidoNome, salaId, salaNome, inicio, fim }`

Todo atendimento nasce com velório, que pode ser alterado mas não removido. Cancelar um atendimento remove seu velório da agenda. Atendimento cancelado não aceita velório (400 `validacao`).
Atendimento de colega responde 404, como se não existisse.

## Desenvolvimento

API na porta 3333. Front na porta 5173, com proxy de `/api` para a API.
