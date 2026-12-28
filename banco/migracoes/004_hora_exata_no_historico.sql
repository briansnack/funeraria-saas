-- now() é a hora em que a transação começou: ações gravadas juntas, como registrar o atendimento e marcar
-- o velório, empatavam e apareciam fora de ordem no histórico. clock_timestamp() é a hora de cada ação.
alter table auditoria alter column criado_em set default clock_timestamp();
