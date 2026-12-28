-- Cada arquivo passa a ser de um documento do checklist, no máximo um por documento.
-- NOT NULL de propósito: se já houver arquivo solto, a migração para em vez de escolher um documento por conta própria.
alter table documentos add unique (id, atendimento_id, funeraria_id);
alter table arquivos add column documento_id uuid not null unique;
-- A chave composta impede ligar o arquivo ao documento de outro atendimento ou de outra empresa.
alter table arquivos add foreign key (documento_id, atendimento_id, funeraria_id)
  references documentos (id, atendimento_id, funeraria_id);
grant insert (documento_id) on arquivos to funeraria_app;
