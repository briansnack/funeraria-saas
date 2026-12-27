-- Papéis (dono e funcionário), leitura do histórico e recuperação de senha por código.

-- Quem já existe criou a própria funerária, então é dono. Daqui em diante o padrão é o papel com menos poder.
alter table usuarios
  add column papel text not null default 'dono' check (papel in ('dono', 'funcionario')),
  -- Quem sai da equipe é desativado, não apagado: o histórico continua mostrando quem fez o quê.
  add column ativo boolean not null default true;
alter table usuarios alter column papel set default 'funcionario';

-- Atende o histórico, do mais recente para o mais antigo.
create index on auditoria (funeraria_id, criado_em desc, id desc);

-- No máximo um código por usuário: pedir outro substitui o anterior.
create table recuperacoes (
  usuario_id uuid primary key,
  funeraria_id uuid not null,
  -- HMAC calculado pela API. Um hash simples de 6 dígitos seria descoberto em segundos por quem copiasse o banco.
  codigo_hash bytea not null check (octet_length(codigo_hash) = 32),
  expira_em timestamptz not null,
  tentativas int not null default 0,
  foreign key (usuario_id, funeraria_id) references usuarios (id, funeraria_id)
);
alter table recuperacoes enable row level security;
create policy mesma_empresa on recuperacoes
  using (funeraria_id = nullif(current_setting('app.funeraria_id', true), '')::uuid)
  with check (funeraria_id = nullif(current_setting('app.funeraria_id', true), '')::uuid);

create or replace function criar_conta(p_funeraria text, p_nome text, p_email text, p_senha_hash text)
returns table (usuario_id uuid, funeraria_id uuid)
language sql security definer set search_path = '' as $$
  with f as (
    insert into public.funerarias (nome) values (p_funeraria) returning id
  )
  insert into public.usuarios (funeraria_id, nome, email, senha_hash, papel)
  select f.id, p_nome, lower(p_email), p_senha_hash, 'dono' from f
  returning id, funeraria_id;
$$;

-- Usuário desativado se comporta como inexistente no login, na sessão e na recuperação.
create or replace function buscar_login(p_email text)
returns table (usuario_id uuid, funeraria_id uuid, senha_hash text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.funeraria_id, u.senha_hash from public.usuarios u where u.email = lower(p_email) and u.ativo;
$$;

-- O papel é lido a cada requisição, e desativar alguém derruba a sessão aberta na hora.
drop function buscar_sessao(bytea);
create function buscar_sessao(p_token_hash bytea)
returns table (usuario_id uuid, funeraria_id uuid, nome text, email text, papel text, funeraria_nome text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.funeraria_id, u.nome, u.email, u.papel, f.nome
  from public.sessoes s
  join public.usuarios u on u.id = s.usuario_id
  join public.funerarias f on f.id = u.funeraria_id
  where s.token_hash = p_token_hash and s.expira_em > now() and u.ativo;
$$;

-- Devolve o nome só quando o e-mail existe. A API responde igual nos dois casos.
create function criar_recuperacao(p_email text, p_codigo_hash bytea, p_expira_em timestamptz)
returns table (nome text)
language sql security definer set search_path = '' as $$
  with u as (
    select id, funeraria_id, nome from public.usuarios where email = lower(p_email) and ativo
  ), r as (
    insert into public.recuperacoes (usuario_id, funeraria_id, codigo_hash, expira_em)
    select u.id, u.funeraria_id, p_codigo_hash, p_expira_em from u
    on conflict (usuario_id) do update
      set codigo_hash = excluded.codigo_hash, expira_em = excluded.expira_em, tentativas = 0
    returning 1
  )
  select u.nome from u, r;
$$;

create function redefinir_senha(p_email text, p_codigo_hash bytea, p_senha_hash text)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  r public.recuperacoes;
begin
  -- Conta a tentativa antes de comparar, em um comando só: pedidos simultâneos não ganham chances extras.
  update public.recuperacoes c set tentativas = c.tentativas + 1
  from public.usuarios u
  where u.email = lower(p_email) and u.ativo and c.usuario_id = u.id
    and c.expira_em > now() and c.tentativas < 5
  returning c.* into r;
  if not found or r.codigo_hash <> p_codigo_hash then
    return false;
  end if;

  update public.usuarios set senha_hash = p_senha_hash where id = r.usuario_id;
  delete from public.recuperacoes where usuario_id = r.usuario_id;
  -- Se a senha antiga vazou, quem entrou com ela perde o acesso.
  delete from public.sessoes where usuario_id = r.usuario_id;
  insert into public.auditoria (funeraria_id, usuario_id, acao, entidade, entidade_id)
  values (r.funeraria_id, r.usuario_id, 'redefinir_senha', 'usuario', r.usuario_id);
  return true;
end $$;

grant execute on function
  buscar_sessao(bytea), criar_recuperacao(text, bytea, timestamptz), redefinir_senha(text, bytea, text)
to funeraria_app;

-- Gestão da equipe pelo dono. senha_hash pode ser gravada, nunca lida; o papel não pode ser escolhido nem alterado.
grant select (id, funeraria_id, nome, email, papel, ativo, criado_em),
      insert (funeraria_id, nome, email, senha_hash),
      update (ativo)
  on usuarios to funeraria_app;
-- O dono lê o histórico pela API, que confere o papel. Alterar e apagar continuam proibidos.
grant select on auditoria to funeraria_app;
