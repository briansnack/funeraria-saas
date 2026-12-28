-- Atendimento separado por funcionário, arquivos anexados, tabela de serviços e valores.
--
-- Além da empresa, a API passa a informar quem está usando o sistema:
--   app.usuario_id  a pessoa logada
--   app.papel       'dono' vê todos os atendimentos; qualquer outro valor vê só os próprios
-- As políticas "restrictive" se somam à mesma_empresa: a linha precisa passar nas duas.

-- Serviços e preços ----------------------------------------------------------

create table servicos (
  id uuid primary key default gen_random_uuid(),
  funeraria_id uuid not null references funerarias,
  nome text not null check (btrim(nome) <> ''),
  -- Dinheiro em centavos inteiros: número com casas decimais acumula erro de arredondamento.
  valor_centavos int not null check (valor_centavos between 0 and 100000000),
  constraint servicos_nome_key unique (funeraria_id, nome),
  unique (id, funeraria_id)
);
alter table servicos enable row level security;
create policy mesma_empresa on servicos
  using (funeraria_id = nullif(current_setting('app.funeraria_id', true), '')::uuid)
  with check (funeraria_id = nullif(current_setting('app.funeraria_id', true), '')::uuid);
create policy so_dono_cria on servicos as restrictive for insert
  with check (current_setting('app.papel', true) = 'dono');
create policy so_dono_altera on servicos as restrictive for update
  using (current_setting('app.papel', true) = 'dono');

-- Toda funerária começa com uma tabela de exemplo, que o dono ajusta.
create function criar_servicos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.servicos (funeraria_id, nome, valor_centavos) values
    (new.id, 'Sepultamento simples', 250000),
    (new.id, 'Sepultamento completo', 450000),
    (new.id, 'Cremação', 550000),
    (new.id, 'Traslado', 120000);
  return null;
end $$;
create trigger criar_servicos after insert on funerarias
for each row execute function criar_servicos();

insert into servicos (funeraria_id, nome, valor_centavos)
select f.id, s.nome, s.valor
from funerarias f
cross join (values ('Sepultamento simples', 250000), ('Sepultamento completo', 450000),
                   ('Cremação', 550000), ('Traslado', 120000)) as s (nome, valor);

-- Atendimentos ---------------------------------------------------------------

alter table atendimentos
  add column criado_por uuid,
  -- Nulos só nos atendimentos anteriores a esta migração: a API exige o serviço nos novos.
  add column servico_id uuid,
  -- Cópia do preço do dia: mudar a tabela não altera o que já foi combinado com a família.
  add column valor_centavos int,
  add column forma_pagamento text check (forma_pagamento in ('pix', 'cartao', 'boleto'));

-- Quem criou está no histórico. Sem registro, o atendimento fica com o dono.
-- Gatilhos desligados para esta carga não contar como alteração feita hoje.
alter table atendimentos disable trigger user;
update atendimentos a set criado_por = coalesce(
  (select h.usuario_id from auditoria h
   where h.funeraria_id = a.funeraria_id and h.entidade = 'atendimento' and h.acao = 'criar' and h.entidade_id = a.id
   order by h.criado_em limit 1),
  (select u.id from usuarios u where u.funeraria_id = a.funeraria_id and u.papel = 'dono' order by u.criado_em limit 1));
alter table atendimentos enable trigger user;

alter table atendimentos
  alter column criado_por set not null,
  add foreign key (criado_por, funeraria_id) references usuarios (id, funeraria_id),
  add constraint atendimentos_servico_fkey foreign key (servico_id, funeraria_id) references servicos (id, funeraria_id),
  add check ((servico_id is null) = (valor_centavos is null));
create index on atendimentos (funeraria_id, criado_por, criado_em desc);

-- O valor sai sempre da tabela de serviços; a API não tem permissão para escrever nele.
create function definir_valor() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.servico_id is not distinct from old.servico_id then
    return new;
  end if;
  new.valor_centavos := null;
  if new.servico_id is not null then
    select s.valor_centavos into new.valor_centavos from public.servicos s
    where s.id = new.servico_id and s.funeraria_id = new.funeraria_id;
    if not found then
      raise exception 'Serviço inexistente.'
        using errcode = 'foreign_key_violation', constraint = 'atendimentos_servico_fkey';
    end if;
  end if;
  return new;
end $$;
create trigger definir_valor before insert or update of servico_id on atendimentos
for each row execute function definir_valor();

create policy so_responsavel on atendimentos as restrictive
  using (current_setting('app.papel', true) = 'dono'
         or criado_por = nullif(current_setting('app.usuario_id', true), '')::uuid)
  with check (current_setting('app.papel', true) = 'dono'
              or criado_por = nullif(current_setting('app.usuario_id', true), '')::uuid);

-- Arquivos -------------------------------------------------------------------

create table arquivos (
  id uuid primary key,
  funeraria_id uuid not null,
  atendimento_id uuid not null,
  nome text not null check (btrim(nome) <> ''),
  tipo text not null check (tipo in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  tamanho int not null check (tamanho between 1 and 10485760),
  -- Cifrado pela API, como os CPFs. No banco, segue o mesmo isolamento e o mesmo backup dos dados.
  conteudo bytea not null,
  enviado_por uuid not null,
  criado_em timestamptz not null default now(),
  foreign key (atendimento_id, funeraria_id) references atendimentos (id, funeraria_id),
  foreign key (enviado_por, funeraria_id) references usuarios (id, funeraria_id)
);
create index on arquivos (atendimento_id);
-- Dado cifrado não comprime: tentar só gastaria processamento.
alter table arquivos alter column conteudo set storage external;
alter table arquivos enable row level security;
create policy mesma_empresa on arquivos
  using (funeraria_id = nullif(current_setting('app.funeraria_id', true), '')::uuid)
  with check (funeraria_id = nullif(current_setting('app.funeraria_id', true), '')::uuid);

-- O que pertence a um atendimento só aparece para quem vê o atendimento.
-- A consulta de dentro da política também passa pelo RLS de atendimentos.
do $$
declare
  t text;
begin
  foreach t in array array['documentos', 'velorios', 'arquivos'] loop
    execute format('create policy do_atendimento on %I as restrictive
      using (exists (select from atendimentos a where a.id = atendimento_id))
      with check (exists (select from atendimentos a where a.id = atendimento_id))', t);
  end loop;
end $$;

-- O histórico, que cita atendimentos de todos, só o dono lê. Gravar continua liberado para a equipe.
create policy so_dono_le on auditoria as restrictive for select
  using (current_setting('app.papel', true) = 'dono');

-- Disponibilidade ------------------------------------------------------------

-- Quem marca precisa saber que a sala está ocupada, mas não por quem. A função enxerga a agenda
-- inteira da empresa e devolve só sala e horário. p_ignorar é o atendimento que está sendo remarcado.
create function horarios_ocupados(p_inicio timestamptz, p_fim timestamptz, p_ignorar uuid)
returns table (sala_id uuid, inicio timestamptz, fim timestamptz)
language sql stable security definer set search_path = '' as $$
  select v.sala_id, v.inicio, v.fim from public.velorios v
  where v.funeraria_id = nullif(current_setting('app.funeraria_id', true), '')::uuid
    and v.inicio < p_fim and v.fim > p_inicio
    and v.atendimento_id is distinct from p_ignorar
  order by v.inicio;
$$;

-- Privilégios ----------------------------------------------------------------

grant execute on function horarios_ocupados(timestamptz, timestamptz, uuid) to funeraria_app;
grant select, insert (funeraria_id, nome, valor_centavos), update (valor_centavos) on servicos to funeraria_app;
-- Sem valor_centavos, e sem UPDATE em criado_por: o atendimento não muda de responsável.
grant insert (criado_por, servico_id, forma_pagamento), update (servico_id, forma_pagamento) on atendimentos to funeraria_app;
grant select, insert (id, funeraria_id, atendimento_id, nome, tipo, tamanho, conteudo, enviado_por), delete
  on arquivos to funeraria_app;
