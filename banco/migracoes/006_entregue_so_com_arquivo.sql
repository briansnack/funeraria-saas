-- Documento só conta como entregue quando o arquivo foi enviado; antes, dava para marcar à mão.
-- Quem estava marcado sem arquivo volta a ficar pendente. O histórico de quem marcou continua lá.
update documentos d set entregue = exists (select from arquivos f where f.documento_id = d.id)
where entregue <> exists (select from arquivos f where f.documento_id = d.id);
