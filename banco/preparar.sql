-- Rode uma única vez, como superusuário:
--   psql -U postgres -f banco/preparar.sql
-- Não apaga nada: para no primeiro erro se algum papel ou o banco já existir.
-- As mensagens ficam sem acento porque o console do Windows pode não usar UTF-8.
\set ON_ERROR_STOP on
\encoding UTF8

do $$
begin
  if exists (select from pg_database where datname = 'funeraria')
     or exists (select from pg_roles where rolname in ('funeraria_dono', 'funeraria_app')) then
    raise exception 'O banco funeraria ou um dos papeis (funeraria_dono, funeraria_app) existe neste servidor. Nada foi alterado.';
  end if;
end $$;

-- Dois papéis porque o dono das tabelas ignora o acesso por linha (RLS):
-- a API usa outro papel, sem poder sobre a estrutura e sempre sujeito às políticas.
-- Em transação: errar a confirmação da senha desfaz os papéis e permite rodar de novo.
begin;
create role funeraria_dono login nosuperuser nocreatedb nocreaterole nobypassrls;
create role funeraria_app login nosuperuser nocreatedb nocreaterole nobypassrls;
-- \password pede a senha na hora e envia só o hash: ela não fica no arquivo, no Git nem no log.
\echo
\echo '1 de 2: crie a senha de funeraria_dono (dono das tabelas, usado para rodar as migrations). Digite duas vezes:'
\password funeraria_dono
\echo
\echo '2 de 2: crie a senha de funeraria_app (usado pela API). Use uma senha diferente. Digite duas vezes:'
\password funeraria_app
commit;

create database funeraria owner funeraria_dono encoding 'UTF8' template template0;
-- Por padrão qualquer papel do servidor pode conectar; aqui só o dono e a API.
revoke all on database funeraria from public;
grant connect on database funeraria to funeraria_app;
\echo
\echo 'Pronto: banco funeraria criado.'
