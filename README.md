# Funerária SaaS

Sistema de gestão para funerárias: atendimentos, checklist de documentos com os arquivos, agenda de velórios e valores. Várias funerárias usam o mesmo sistema, cada uma enxergando só os próprios dados.

Projeto de estudo e portfólio. Todos os dados de exemplo são fictícios.

## Tecnologias

- **Front:** React, React Router e Vite
- **Back:** Node.js 24, Express e Zod
- **Banco:** PostgreSQL, com SQL puro

## Funcionalidades

- Cadastro da funerária, login e recuperação de senha por código enviado ao e-mail
- Dois papéis: o dono vê tudo, gerencia a equipe e acompanha histórico e valores; o funcionário vê só os atendimentos que registrou
- Equipe com o valor vendido por cada pessoa
- Histórico do que cada pessoa registrou, marcou ou alterou, com filtro por pessoa
- Atendimentos com dados do falecido, do responsável e do sepultamento
- Lista de atendimentos com filtro por data do registro, situação e, para o dono, por pessoa
- Envio, consulta e troca do arquivo de cada documento (PDF ou imagem, até 10 MB), visível para quem registrou e para o dono
- Preço padrão por serviço, com o valor guardado em cada atendimento
- Página de valores do dono, com gráficos clicáveis por pagamento, serviço e funcionário, e filtro por categoria, dia, mês e forma de pagamento
- Checklist de documentos criado junto com cada atendimento
- Agenda semanal de velórios por sala, com conferência de disponibilidade ao preencher e sem conflito de horário
- Cancelamento que libera a sala automaticamente
- Modo claro e escuro, com a escolha guardada no navegador

## Segurança

- **Isolamento entre empresas:** Row Level Security no PostgreSQL. A API usa um papel sem poder sobre as tabelas e se recusa a iniciar com um papel que ignore o isolamento.
- **Isolamento entre funcionários:** também por Row Level Security. A conferência de horários mostra que a sala está ocupada, sem dizer por qual atendimento.
- **Arquivos:** cifrados com AES-256-GCM antes de ir para o banco, com o tipo conferido pelo conteúdo, não pelo nome.
- **Dados pessoais:** CPF e telefone cifrados com AES-256-GCM, com cada valor preso à empresa, ao registro e ao campo. Nomes, local e observações não são cifrados.
- **Senhas:** hash scrypt com sal aleatório.
- **Sessão:** cookie `HttpOnly` e `SameSite=Strict`; o banco guarda só o hash do token.
- **Recuperação de senha:** código de uso único, válido por 15 minutos e com até 5 tentativas; o banco guarda só o HMAC. A resposta não revela se o e-mail tem conta, e trocar a senha encerra as sessões abertas.
- **Permissões:** o papel é conferido no servidor a cada requisição, e desativar alguém encerra o acesso na hora.
- **Abuso:** limite de tentativas por IP e por conta, conferência de origem e validação de toda entrada.
- **Auditoria:** registro de quem criou, alterou ou visualizou cada atendimento. A API não consegue alterar nem apagar esses registros.

## Como rodar

Precisa de Node.js 24 e PostgreSQL. Testado no PostgreSQL 18. Rode os comandos na raiz do projeto.

1. Instale as dependências:

   ```powershell
   npm install
   ```

2. Crie os papéis e o banco. O comando pede a senha do usuário `postgres` e depois duas senhas novas. Ajuste o caminho à sua versão:

   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -f banco/preparar.sql
   ```

3. Crie os arquivos de configuração, com uma chave de cifra nova:

   ```powershell
   npm run configurar -w back
   ```

4. Preencha `PGPASSWORD` com as senhas do passo 2: a de `funeraria_app` em `back/.env` e a de `funeraria_dono` em `back/.env.migracao`. Confira também `PGPORT`, se o seu PostgreSQL não usa a porta 5432.

5. Crie as tabelas:

   ```powershell
   npm run migrar -w back
   ```

6. Inicie a API e o front, cada um em um terminal:

   ```powershell
   npm run dev:back
   ```

   ```powershell
   npm run dev:front
   ```

7. Abra <http://localhost:5173> e crie uma conta.

### Dados de demonstração

Cria uma funerária fictícia com equipe, cerca de 150 atendimentos e 60 dias de histórico, sem mexer nas outras contas. Só funciona em desenvolvimento:

```powershell
npm run demonstracao -w back
```

O comando mostra os e-mails e a senha de teste.

### E-mail de recuperação de senha

O envio usa uma conta do Gmail com verificação em duas etapas:

1. Crie uma senha de app em <https://myaccount.google.com/apppasswords>.
2. Em `back/.env`, preencha `EMAIL_USUARIO` com o endereço e `EMAIL_SENHA` com a senha de app.
3. Reinicie a API.

Sem isso, em desenvolvimento, o código aparece no terminal da API.

Os arquivos `.env` não vão para o Git. Guarde uma cópia segura de `CHAVE_CIFRA`: sem ela, CPF e telefone não podem ser recuperados.

## Testes

Os testes da API usam um banco separado. Crie-o uma vez:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "create database funeraria_teste owner funeraria_dono encoding 'UTF8' template template0"
```

```powershell
npm run migrar -w back -- funeraria_teste
```

Depois:

```powershell
npm test
```

```powershell
npm test -w front
```

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `front/` | Telas em React |
| `back/` | API, segurança e testes |
| `banco/` | Criação do banco, migrações e teste de isolamento |
| `docs/contrato.md` | Tabelas, rotas e formatos que as três partes seguem |
| `.claude/agents/` | Agentes do Claude Code usados no desenvolvimento |

## Limites conhecidos

- Se duas pessoas editam o mesmo atendimento ao mesmo tempo, vale a última gravação.
- O dono define a senha inicial de cada funcionário; não há convite por e-mail.
- Cada funerária tem um único dono.
- O limite de tentativas fica na memória e vale para uma única instância da API.
