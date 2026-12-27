-- Estrutura inicial. Roda como funeraria_dono; o executor envolve o arquivo em uma transação.
--
-- Várias funerárias dividem as mesmas tabelas. O isolamento tem três camadas:
--   1. RLS: a API só enxerga e grava linhas da empresa definida em app.funeraria_id.
--   2. Chaves estrangeiras com funeraria_id: um registro não se liga a outro de outra empresa.
--   3. Privilégios mínimos: a API só recebe as operações que usa.

-- O PostgreSQL libera a execução de toda função nova para qualquer papel. Aqui o padrão
-- passa a ser negar, nas funções deste arquivo e das próximas migrações.
alter default privileges revoke execute on functions from public;

-- Permite comparar uuid com "=" na restrição que impede conflito de sala.
create extension btree_gist;

create table funerarias (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (btrim(nome) <> ''),
  criado_em timestamptz not null default now()
);

create table usuarios (
  id uuid primary key default gen_random_uuid(),
  funeraria_id uuid not null references funerarias,
  nome text not null check (btrim(nome) <> ''),
  -- Único no sistema inteiro: no login ainda não se sabe a empresa, só o e-mail.
  email text not null constraint usuarios_email_key unique check (email = lower(email) and btrim(email) <> ''),
  senha_hash text not null check (senha_hash <> ''),
  criado_em timestamptz not null default now(),
  -- Parece redundante, mas é o alvo exigido pelas chaves estrangeiras com funeraria_id.
  unique (id, funeraria_id)
);

create table sessoes (
  -- Só o SHA-256 do token: quem obtiver uma cópia do banco não consegue usar as sessões.
  token_hash bytea primary key check (octet_length(token_hash) = 32),
  usuario_id uuid not null,
  funeraria_id uuid not null,
  expira_em timestamptz not null,
  criado_em timestamptz not null default now(),
  foreign key (usuario_id, funeraria_id) references usuarios (id, funeraria_id)
);
create index on sessoes (expira_em);

create table salas (
  id uuid primary key default gen_random_uuid(),
  funeraria_id uuid not null references funerarias,
  nome text not null check (btrim(nome) <> ''),
  constraint salas_nome_key unique (funeraria_id, nome),
  unique (id, funeraria_id)
);

create table atendimentos (
  id uuid primary key default gen_random_uuid(),
  funeraria_id uuid not null references funerarias,
  falecido_nome text not null check (btrim(falecido_nome) <> ''),
  -- As colunas *_cifrado chegam cifradas pela API; a chave nunca passa pelo banco.
  -- O CPF do falecido é opcional: a família pode não ter o documento na abertura.
  falecido_cpf_cifrado text,
  data_obito date not null,
  responsavel_nome text not null check (btrim(responsavel_nome) <> ''),
  responsavel_cpf_cifrado text not null,
  responsavel_telefone_cifrado text not null,
  local_sepultamento text,
  sepultamento_em timestamptz,
  observacoes text,
  status text not null default 'aberto'
    check (status in ('aberto', 'em_andamento', 'concluido', 'cancelado')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, funeraria_id)
);
-- Atende a lista da empresa, dos mais recentes para os mais antigos.
create index on atendimentos (funeraria_id, criado_em desc);

create table documentos (
  id uuid primary key default gen_random_uuid(),
  funeraria_id uuid not null,
  atendimento_id uuid not null,
  nome text not null check (btrim(nome) <> ''),
  entregue boolean not null default false,
  unique (atendimento_id, nome),
  foreign key (atendimento_id, funeraria_id) references atendimentos (id, funeraria_id)
);

create table velorios (
  id uuid primary key default gen_random_uuid(),
  funeraria_id uuid not null,
  atendimento_id uuid not null,
  sala_id uuid not null,
  inicio timestamptz not null,
  fim timestamptz not null,
  constraint velorios_periodo_valido check (fim > inicio),
  -- Unicidade e exclusão são verificadas antes da chave estrangeira. Sem funeraria_id nas duas,
  -- o tipo do erro revelaria que existe um registro em outra empresa.
  constraint velorios_atendimento_key unique (atendimento_id, funeraria_id),
  -- No banco, e não na API: duas reservas simultâneas passariam por uma consulta prévia.
  -- '[)' exclui o fim do período, então um velório pode começar quando o anterior termina.
  constraint velorios_sem_conflito exclude using gist
    (funeraria_id with =, sala_id with =, tstzrange(inicio, fim, '[)') with &&),
  constraint velorios_atendimento_fkey foreign key (atendimento_id, funeraria_id) references atendimentos (id, funeraria_id),
  constraint velorios_sala_fkey foreign key (sala_id, funeraria_id) references salas (id, funeraria_id)
);
-- Atende a agenda por período.
create index on velorios (funeraria_id, inicio);

-- Registra quem fez o quê, só com ids: dado pessoal aqui ficaria sem cifra e sem como corrigir.
create table auditoria (
  id uuid primary key default gen_random_uuid(),
  funeraria_id uuid not null,
  usuario_id uuid not null,
  acao text not null,
  entidade text not null,
  entidade_id uuid,
  criado_em timestamptz not null default now(),
  foreign key (usuario_id, funeraria_id) references usuarios (id, funeraria_id)
);

-- Acesso por linha: a mesma política em todas as tabelas. USING filtra o que se lê, altera ou apaga;
-- WITH CHECK barra gravar em nome de outra empresa.
-- Sem empresa definida a comparação dá nulo e nada aparece: esquecer de definir bloqueia, não vaza.
-- nullif: depois de um set_config local, o valor volta a '' e não a nulo, e '' não converte para uuid.
do $$
declare
  t text;
  regra text;
begin
  foreach t in array array['funerarias', 'usuarios', 'sessoes', 'salas', 'atendimentos', 'documentos', 'velorios', 'auditoria'] loop
    regra := format('%I = nullif(current_setting(''app.funeraria_id'', true), '''')::uuid',
                    case t when 'funerarias' then 'id' else 'funeraria_id' end);
    execute format('alter table %I enable row level security', t);
    execute format('create policy mesma_empresa on %I using (%s) with check (%s)', t, regra, regra);
  end loop;
end $$;

-- Gatilhos ------------------------------------------------------------------
-- Toda função fixa search_path vazio e escreve public. nos nomes, para ninguém
-- conseguir trocar uma tabela por outra de mesmo nome em outro esquema.

create function marcar_atualizacao() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.atualizado_em := now();
  return new;
end $$;

create trigger marcar_atualizacao before update on atendimentos
for each row execute function marcar_atualizacao();

-- Todo atendimento nasce com o checklist completo, para nenhum documento ser esquecido.
-- SECURITY DEFINER (roda como o dono): assim a API não precisa poder inserir documentos.
create function criar_documentos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.documentos (funeraria_id, atendimento_id, nome)
  select new.funeraria_id, new.id, nome
  from unnest(array[
    'Declaração de óbito',
    'Certidão de óbito',
    'Documento do falecido',
    'Documento do responsável',
    'Autorização de sepultamento'
  ]) as nome;
  return null;
end $$;

create trigger criar_documentos after insert on atendimentos
for each row execute function criar_documentos();

-- Cancelar libera a sala na mesma transação, sem depender de a API lembrar.
create function remover_velorio_cancelado() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.velorios where atendimento_id = new.id and funeraria_id = new.funeraria_id;
  return null;
end $$;

create trigger remover_velorio_cancelado after update on atendimentos
for each row when (new.status = 'cancelado') execute function remover_velorio_cancelado();

-- Atendimento cancelado não pode ocupar sala.
-- Roda com os privilégios da API, para o RLS esconder atendimentos de outra empresa também aqui.
create function exigir_atendimento_ativo() returns trigger
language plpgsql set search_path = '' as $$
declare
  situacao text;
begin
  -- FOR SHARE espera um cancelamento simultâneo terminar e lê o status já atualizado.
  -- Com o status no WHERE, a linha ainda "aberta" seria descartada sem travar.
  select status into situacao from public.atendimentos
  where id = new.atendimento_id and funeraria_id = new.funeraria_id
  for share;
  if situacao = 'cancelado' then
    raise exception 'Atendimento cancelado não aceita velório.'
      using errcode = 'check_violation', constraint = 'velorios_atendimento_ativo';
  end if;
  return new;
end $$;

create trigger exigir_atendimento_ativo before insert or update on velorios
for each row execute function exigir_atendimento_ativo();

-- Cadastro, login e sessão --------------------------------------------------
-- Acontecem antes de se conhecer a empresa, quando o RLS esconderia tudo. Em vez de abrir as
-- tabelas para a API, estas funções rodam como o dono e devolvem só o necessário.

-- Empresa e primeiro usuário em um comando só: se o e-mail já existir, nada é gravado.
create function criar_conta(p_funeraria text, p_nome text, p_email text, p_senha_hash text)
returns table (usuario_id uuid, funeraria_id uuid)
language sql security definer set search_path = '' as $$
  with f as (
    insert into public.funerarias (nome) values (p_funeraria) returning id
  )
  insert into public.usuarios (funeraria_id, nome, email, senha_hash)
  select f.id, p_nome, lower(p_email), p_senha_hash from f
  returning id, funeraria_id;
$$;

-- Único caminho até senha_hash, um e-mail por vez: a API não consegue listar os hashes.
create function buscar_login(p_email text)
returns table (usuario_id uuid, funeraria_id uuid, senha_hash text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.funeraria_id, u.senha_hash from public.usuarios u where u.email = lower(p_email);
$$;

-- A empresa vem do cadastro do usuário, nunca de quem chama. Usuário inexistente viola o NOT NULL.
-- A limpeza das vencidas aproveita o login e dispensa uma tarefa agendada.
create function criar_sessao(p_usuario_id uuid, p_token_hash bytea, p_expira_em timestamptz)
returns void
language sql security definer set search_path = '' as $$
  delete from public.sessoes where expira_em <= now();
  insert into public.sessoes (token_hash, usuario_id, funeraria_id, expira_em)
  values (p_token_hash, p_usuario_id,
          (select u.funeraria_id from public.usuarios u where u.id = p_usuario_id), p_expira_em);
$$;

create function buscar_sessao(p_token_hash bytea)
returns table (usuario_id uuid, funeraria_id uuid, nome text, email text, funeraria_nome text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.funeraria_id, u.nome, u.email, f.nome
  from public.sessoes s
  join public.usuarios u on u.id = s.usuario_id
  join public.funerarias f on f.id = u.funeraria_id
  where s.token_hash = p_token_hash and s.expira_em > now();
$$;

create function encerrar_sessao(p_token_hash bytea)
returns void
language sql security definer set search_path = '' as $$
  delete from public.sessoes where token_hash = p_token_hash;
$$;

-- Privilégios da API ---------------------------------------------------------
-- funerarias, usuarios e sessoes não aparecem abaixo: só pelas funções acima.
-- As colunas são listadas para a API não poder trocar id, empresa nem datas de controle.
-- Exceção: o id do atendimento é gerado pela API na criação, pois entra na cifra do CPF e do telefone.
grant execute on function
  criar_conta(text, text, text, text), buscar_login(text), criar_sessao(uuid, bytea, timestamptz),
  buscar_sessao(bytea), encerrar_sessao(bytea)
to funeraria_app;

grant select on salas, atendimentos, documentos, velorios to funeraria_app;
grant insert (funeraria_id, nome) on salas to funeraria_app;
-- Sem DELETE: atendimento é cancelado, não apagado, para o histórico continuar existindo.
grant insert (id, funeraria_id, falecido_nome, falecido_cpf_cifrado, data_obito, responsavel_nome,
              responsavel_cpf_cifrado, responsavel_telefone_cifrado, local_sepultamento, sepultamento_em, observacoes),
      update (falecido_nome, falecido_cpf_cifrado, data_obito, responsavel_nome,
              responsavel_cpf_cifrado, responsavel_telefone_cifrado, local_sepultamento, sepultamento_em, observacoes, status)
  on atendimentos to funeraria_app;
grant update (entregue) on documentos to funeraria_app;
grant insert (funeraria_id, atendimento_id, sala_id, inicio, fim), update (sala_id, inicio, fim), delete
  on velorios to funeraria_app;
-- Só inserção: quem invadir a API não consegue ler nem apagar o rastro.
grant insert (funeraria_id, usuario_id, acao, entidade, entidade_id) on auditoria to funeraria_app;
