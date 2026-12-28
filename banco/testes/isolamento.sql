-- Prova o isolamento entre duas empresas e as regras garantidas pelo banco.
--   psql -U funeraria_app -d <banco com as migrações> -f banco/testes/isolamento.sql
-- Roda como funeraria_app porque o dono e o superusuário ignoram o RLS e o teste não provaria nada.
-- Tudo é desfeito no final. Qualquer falha interrompe com erro.
\set ON_ERROR_STOP on
\encoding UTF8
begin;

do $$
declare
  a uuid; b uuid; usuario_a uuid; usuario_b uuid; funcionario uuid;
  sala_a uuid; sala_b uuid;
  a1 uuid; a2 uuid; b1 uuid;
  velorio_b uuid;
  email_a text := gen_random_uuid() || '@teste.invalid';
  token bytea := sha256(gen_random_uuid()::text::bytea);
  vencido bytea := sha256(gen_random_uuid()::text::bytea);
  codigo bytea := sha256('codigo');
  t text; n int; caso record; obtido text;
  novo text := 'insert into atendimentos (funeraria_id, falecido_nome, data_obito, responsavel_nome, responsavel_cpf_cifrado, responsavel_telefone_cifrado, criado_por)
                values ($1, ''Falecido Fictício'', ''2026-01-01'', ''Responsável Fictício'', ''x'', ''x'', nullif(current_setting(''app.usuario_id'', true), '''')::uuid) returning id';
  arquivo text := 'insert into arquivos (id, funeraria_id, atendimento_id, documento_id, nome, tipo, tamanho, conteudo, enviado_por) values (gen_random_uuid(), %1$L, %2$L, (select id from documentos where atendimento_id = %2$L order by nome limit 1), ''x.pdf'', ''application/pdf'', 1, ''x'', %3$L)';
  servico uuid; servico_b uuid; f1 uuid;
  velorio text := 'insert into velorios (funeraria_id, atendimento_id, sala_id, inicio, fim) values (%L, %L, %L, %L, %L)';
begin
  assert current_user = 'funeraria_app', 'rode como funeraria_app';
  assert not (select rolsuper or rolbypassrls from pg_roles where rolname = current_user), 'papel com poder demais';

  -- Contas e sessões
  select usuario_id, funeraria_id into usuario_a, a from criar_conta('Empresa A', 'Usuário A', upper(email_a), 'hash-a');
  select usuario_id, funeraria_id into usuario_b, b from criar_conta('Empresa B', 'Usuário B', gen_random_uuid() || '@teste.invalid', 'hash-b');
  assert (select (l.usuario_id, l.funeraria_id, l.senha_hash) = (usuario_a, a, 'hash-a') from buscar_login(email_a) l), 'buscar_login';
  perform criar_sessao(usuario_a, token, now() + interval '8 hours');
  assert (select (s.usuario_id, s.funeraria_id, s.nome, s.email, s.papel, s.funeraria_nome) = (usuario_a, a, 'Usuário A', email_a, 'dono', 'Empresa A')
          from buscar_sessao(token) s), 'buscar_sessao';
  perform criar_sessao(usuario_a, vencido, now() - interval '1 second');
  assert not exists (select from buscar_sessao(vencido)), 'sessão vencida aceita';
  perform encerrar_sessao(token);
  assert not exists (select from buscar_sessao(token)), 'sessão encerrada aceita';

  -- Recuperação de senha: código certo funciona uma vez, derruba sessões e trava após cinco erros
  perform criar_sessao(usuario_a, token, now() + interval '8 hours');
  assert not exists (select from criar_recuperacao('ninguem@teste.invalid', codigo, now() + interval '1 hour')), 'recuperação sem conta';
  assert (select nome = 'Usuário A' from criar_recuperacao(upper(email_a), codigo, now() + interval '1 hour')), 'criar_recuperacao';
  assert not redefinir_senha(email_a, sha256('errado'), 'hash-x'), 'aceitou código errado';
  assert redefinir_senha(email_a, codigo, 'hash-novo'), 'recusou código certo';
  assert (select senha_hash = 'hash-novo' from buscar_login(email_a)), 'senha não mudou';
  assert not exists (select from buscar_sessao(token)), 'sessão antiga continuou valendo';
  assert not redefinir_senha(email_a, codigo, 'hash-x'), 'código usado duas vezes';
  perform criar_recuperacao(email_a, codigo, now() - interval '1 second');
  assert not redefinir_senha(email_a, codigo, 'hash-x'), 'aceitou código vencido';
  perform criar_recuperacao(email_a, codigo, now() + interval '1 hour');
  for n in 1..5 loop perform redefinir_senha(email_a, sha256('errado'), 'hash-x'); end loop;
  assert not redefinir_senha(email_a, codigo, 'hash-x'), 'aceitou código após cinco erros';

  -- Dados das duas empresas, vistos pelos donos
  perform set_config('app.papel', 'dono', true);
  perform set_config('app.funeraria_id', b::text, true);
  perform set_config('app.usuario_id', usuario_b::text, true);
  assert (select count(*) = 4 from servicos), 'empresa nova sem a tabela de serviços';
  select id into servico_b from servicos where nome = 'Cremação';
  insert into salas (funeraria_id, nome) values (b, 'Sala') returning id into sala_b;
  execute novo into b1 using b;
  insert into velorios (funeraria_id, atendimento_id, sala_id, inicio, fim)
  values (b, b1, sala_b, '2026-01-02 08:00Z', '2026-01-02 12:00Z') returning id into velorio_b;
  insert into auditoria (funeraria_id, usuario_id, acao, entidade, entidade_id) values (b, usuario_b, 'criar', 'atendimento', b1);
  execute format(arquivo, b, b1, usuario_b);

  perform set_config('app.funeraria_id', a::text, true);
  perform set_config('app.usuario_id', usuario_a::text, true);
  select id into servico from servicos where nome = 'Cremação';
  insert into salas (funeraria_id, nome) values (a, 'Sala') returning id into sala_a;
  execute novo into a1 using a;
  execute novo into a2 using a;
  assert (select count(*) = 5 and not bool_or(entregue) from documentos where atendimento_id = a1), 'gatilho não criou 5 documentos';
  execute format(velorio, a, a1, sala_a, '2026-01-02 08:00Z', '2026-01-02 12:00Z');
  insert into auditoria (funeraria_id, usuario_id, acao, entidade, entidade_id) values (a, usuario_a, 'criar', 'atendimento', a1);

  -- A não lê, altera nem apaga dados de B
  foreach t in array array['salas', 'atendimentos', 'documentos', 'velorios', 'auditoria', 'usuarios', 'servicos', 'arquivos'] loop
    execute format('select count(*) from %I where funeraria_id <> $1', t) into n using a;
    assert n = 0, 'A leu ' || t || ' de B';
  end loop;
  update atendimentos set observacoes = 'x' where id = b1;
  assert not found, 'A alterou atendimento de B';
  update documentos set entregue = true where atendimento_id = b1;
  assert not found, 'A alterou documento de B';
  update velorios set fim = fim + interval '1 hour' where id = velorio_b;
  assert not found, 'A alterou velório de B';
  delete from velorios where id = velorio_b;
  assert not found, 'A apagou velório de B';
  update usuarios set ativo = false where id = usuario_b;
  assert not found, 'A desativou usuário de B';

  delete from arquivos where atendimento_id = b1;
  assert not found, 'A apagou arquivo de B';
  assert not exists (select from horarios_ocupados('2026-01-01Z', '2026-01-03Z', null) h where h.sala_id = sala_b), 'A viu horário de B';

  -- Valor: vem da tabela, e mudar o preço não altera o que já foi registrado
  update atendimentos set servico_id = servico where id = a1;
  assert (select valor_centavos = 550000 from atendimentos where id = a1), 'valor não veio da tabela';
  update servicos set valor_centavos = 1 where id = servico;
  update atendimentos set servico_id = servico, observacoes = 'x' where id = a1;
  assert (select valor_centavos = 550000 from atendimentos where id = a1), 'preço novo mudou atendimento antigo';

  -- Funcionário nasce sem poder de dono e, desativado, perde login, sessão e recuperação
  insert into usuarios (funeraria_id, nome, email, senha_hash) values (a, 'Funcionário', 'f' || email_a, 'hash-f') returning id into funcionario;
  assert (select papel = 'funcionario' from usuarios where id = funcionario), 'papel inicial';
  perform criar_sessao(funcionario, token, now() + interval '8 hours');

  -- Funcionário vê só os próprios atendimentos e o que pertence a eles
  execute format(arquivo, a, a1, usuario_a);
  begin
    execute replace(format(arquivo, a, a1, usuario_a), format('where atendimento_id = %L', a1), format('where atendimento_id = %L', a2));
    assert false, 'arquivo ligado a documento de outro atendimento';
  exception when foreign_key_violation then null;
  end;
  perform set_config('app.usuario_id', funcionario::text, true);
  foreach obtido in array array['', 'funcionario'] loop
    perform set_config('app.papel', obtido, true);
    foreach t in array array['atendimentos', 'documentos', 'velorios', 'arquivos', 'auditoria'] loop
      execute format('select count(*) from %I', t) into n;
      assert n = 0, 'funcionário viu ' || t || ' de colega';
    end loop;
  end loop;
  update atendimentos set observacoes = 'y' where id = a1;
  assert not found, 'funcionário alterou atendimento de colega';
  delete from velorios where atendimento_id = a1;
  assert not found, 'funcionário removeu velório de colega';
  delete from arquivos where atendimento_id = a1;
  assert not found, 'funcionário apagou arquivo de colega';
  update servicos set valor_centavos = 1;
  assert not found, 'funcionário mudou preço';
  assert (select count(*) = 1 from horarios_ocupados('2026-01-02 11:00Z', '2026-01-02 13:00Z', null)), 'horário ocupado não apareceu';
  assert not exists (select from horarios_ocupados('2026-01-02 12:00Z', '2026-01-02 13:00Z', null)), 'horário encostado contou como ocupado';
  assert not exists (select from horarios_ocupados('2026-01-02 11:00Z', '2026-01-02 13:00Z', a1)), 'contou o próprio velório';
  execute novo into f1 using a;
  assert (select count(*) = 1 from atendimentos) and (select count(*) = 5 from documentos), 'funcionário não vê o próprio atendimento';
  for caso in
    select * from (values
      ('atendimento em nome de colega', '42501', replace(replace(novo, '$1', quote_literal(a)), 'nullif(current_setting(''app.usuario_id'', true), '''')', quote_literal(usuario_a))),
      ('passar atendimento a colega', '42501', format('update atendimentos set criado_por = %L', usuario_a)),
      ('velório em atendimento de colega', '42501', format(velorio, a, a2, sala_a, '2026-03-01Z', '2026-03-02Z')),
      ('arquivo em atendimento de colega', '42501', format(arquivo, a, a1, funcionario)),
      ('sala ocupada por colega', '23P01', format(velorio, a, f1, sala_a, '2026-01-02 09:00Z', '2026-01-02 10:00Z')),
      ('criar serviço', '42501', format('insert into servicos (funeraria_id, nome, valor_centavos) values (%L, ''x'', 1)', a))
    ) as v (nome, esperado, comando)
  loop
    begin
      execute caso.comando;
      obtido := 'nenhum erro';
    exception when others then
      obtido := sqlstate;
    end;
    assert obtido = caso.esperado, format('funcionário, %s: esperado %s, obtido %s', caso.nome, caso.esperado, obtido);
  end loop;
  perform set_config('app.papel', 'dono', true);
  perform set_config('app.usuario_id', usuario_a::text, true);
  assert (select count(*) = 3 from atendimentos), 'dono não vê os atendimentos de todos';

  update usuarios set ativo = false where id = funcionario;
  assert not exists (select from buscar_login('f' || email_a)), 'login de usuário desativado';
  assert not exists (select from buscar_sessao(token)), 'sessão de usuário desativado';
  assert not exists (select from criar_recuperacao('f' || email_a, codigo, now() + interval '1 hour')), 'recuperação de usuário desativado';

  -- Comandos que o banco precisa recusar. O código esperado faz parte do teste:
  -- um erro diferente (digitação, por exemplo) não conta como bloqueio.
  for caso in
    select * from (values
      ('sala em nome de B', '42501', format('insert into salas (funeraria_id, nome) values (%L, ''Outra'')', b)),
      ('atendimento em nome de B', '42501', replace(novo, '$1', quote_literal(b))),
      ('velório em nome de B', '42501', format(velorio, b, b1, sala_b, '2026-02-01Z', '2026-02-02Z')),
      ('auditoria em nome de B', '42501', format('insert into auditoria (funeraria_id, usuario_id, acao, entidade) values (%L, %L, ''x'', ''x'')', b, usuario_b)),
      ('auditoria de A com usuário de B', '23503', format('insert into auditoria (funeraria_id, usuario_id, acao, entidade) values (%L, %L, ''x'', ''x'')', a, usuario_b)),
      -- Mesmo horário do velório de B: tem de falhar pela chave, sem revelar que a sala está ocupada.
      ('velório de A em sala de B', '23503', format(velorio, a, a2, sala_b, '2026-01-02 08:00Z', '2026-01-02 12:00Z')),
      ('velório de A em atendimento de B', '42501', format(velorio, a, b1, sala_a, '2026-02-01Z', '2026-02-02Z')),
      ('mudar velório de A para sala de B', '23503', format('update velorios set sala_id = %L where atendimento_id = %L', sala_b, a1)),
      ('trocar a empresa do atendimento', '42501', format('update atendimentos set funeraria_id = %L where id = %L', b, a1)),
      ('serviço de B', '23503', format('update atendimentos set servico_id = %L where id = %L', servico_b, a2)),
      ('serviço em nome de B', '42501', format('insert into servicos (funeraria_id, nome, valor_centavos) values (%L, ''x'', 1)', b)),
      ('escrever o valor', '42501', 'update atendimentos set valor_centavos = 1'),
      ('trocar conteúdo de arquivo', '42501', 'update arquivos set conteudo = ''y'''),
      ('conflito de horário', '23P01', format(velorio, a, a2, sala_a, '2026-01-02 11:59Z', '2026-01-02 13:00Z')),
      ('segundo velório no atendimento', '23505', format(velorio, a, a1, sala_a, '2026-02-01Z', '2026-02-02Z')),
      ('fim antes do início', '23514', format(velorio, a, a2, sala_a, '2026-02-02Z', '2026-02-01Z')),
      ('nome de sala repetido', '23505', format('insert into salas (funeraria_id, nome) values (%L, ''Sala'')', a)),
      ('status inválido', '23514', format('update atendimentos set status = ''outro'' where id = %L', a1)),
      ('e-mail repetido', '23505', format('select criar_conta(''C'', ''C'', %L, ''h'')', upper(email_a))),
      ('sessão de usuário inexistente', '23502', format('select criar_sessao(%L, %L, now())', gen_random_uuid(), token)),
      ('ler sessoes', '42501', 'select 1 from sessoes'),
      ('criar sessão direto', '42501', format('insert into sessoes values (%L, %L, %L, now())', token, usuario_b, b)),
      ('ler senha_hash', '42501', 'select senha_hash from usuarios'),
      ('ler recuperacoes', '42501', 'select 1 from recuperacoes'),
      ('usuário em nome de B', '42501', format('insert into usuarios (funeraria_id, nome, email, senha_hash) values (%L, ''x'', ''x'', ''x'')', b)),
      ('criar dono direto', '42501', format('insert into usuarios (funeraria_id, nome, email, senha_hash, papel) values (%L, ''x'', ''x'', ''x'', ''dono'')', a)),
      ('mudar papel', '42501', 'update usuarios set papel = ''dono'''),
      ('mudar senha direto', '42501', 'update usuarios set senha_hash = ''x'''),
      ('alterar auditoria', '42501', 'update auditoria set acao = ''x'''),
      ('apagar auditoria', '42501', 'delete from auditoria'),
      ('apagar atendimento', '42501', 'delete from atendimentos'),
      ('criar tabela', '42501', 'create table public.x ()')
    ) as v (nome, esperado, comando)
  loop
    begin
      execute caso.comando;
      obtido := 'nenhum erro';
    exception when others then
      obtido := sqlstate;
    end;
    assert obtido = caso.esperado, format('%s: esperado %s, obtido %s', caso.nome, caso.esperado, obtido);
  end loop;

  -- Horário encostado é aceito; cancelar remove o velório e impede outro
  execute format(velorio, a, a2, sala_a, '2026-01-02 12:00Z', '2026-01-02 14:00Z');
  update atendimentos set status = 'cancelado' where id = a1;
  assert not exists (select from velorios where atendimento_id = a1), 'cancelamento não removeu o velório';
  assert exists (select from velorios where atendimento_id = a2), 'cancelamento removeu velório de outro atendimento';
  begin
    execute format(velorio, a, a1, sala_a, '2026-02-01Z', '2026-02-02Z');
    obtido := 'nenhum erro';
  exception when check_violation then
    get stacked diagnostics obtido = constraint_name;
  end;
  assert obtido = 'velorios_atendimento_ativo', 'atendimento cancelado aceitou velório: ' || obtido;

  -- B continua intacta
  perform set_config('app.funeraria_id', b::text, true);
  assert (select count(*) = 1 from velorios) and (select count(*) = 1 from atendimentos)
     and (select count(*) = 5 and not bool_or(entregue) from documentos), 'dados de B mudaram';

  -- Sem empresa definida, com dados existentes: nada aparece e nada é gravado
  perform set_config('app.funeraria_id', '', true);
  foreach t in array array['salas', 'atendimentos', 'documentos', 'velorios', 'auditoria', 'usuarios', 'servicos', 'arquivos'] loop
    execute format('select count(*) from %I', t) into n;
    assert n = 0, t || ' visível sem empresa definida';
  end loop;
  begin
    execute novo using a;
    obtido := 'nenhum erro';
  exception when insufficient_privilege then
    obtido := sqlstate;
  end;
  assert obtido = '42501', 'inseriu sem empresa definida';
end $$;

rollback;
\echo 'Isolamento: todos os testes passaram.'
