# Funerária SaaS

Sistema de gestão para funerárias: atendimentos, checklist de documentos e agenda de velórios. Várias funerárias usam o mesmo sistema, cada uma enxergando só os próprios dados.

Projeto de estudo e portfólio. Todos os dados de exemplo são fictícios.

## Tecnologias

- **Front:** React, React Router e Vite
- **Back:** Node.js 24, Express e Zod
- **Banco:** PostgreSQL, com SQL puro

## Funcionalidades

- Cadastro da funerária e login
- Atendimentos com dados do falecido, do responsável e do sepultamento
- Checklist de documentos criado junto com cada atendimento
- Agenda semanal de velórios por sala, sem conflito de horário
- Cancelamento que libera a sala automaticamente
- Modo claro e escuro, com a escolha guardada no navegador

## Segurança

- **Isolamento entre empresas:** Row Level Security no PostgreSQL. A API usa um papel sem poder sobre as tabelas e se recusa a iniciar com um papel que ignore o isolamento.
- **Dados pessoais:** CPF e telefone cifrados com AES-256-GCM, com cada valor preso à empresa, ao registro e ao campo. Nomes, local e observações não são cifrados.
- **Senhas:** hash scrypt com sal aleatório.
- **Sessão:** cookie `HttpOnly` e `SameSite=Strict`; o banco guarda só o hash do token.
- **Abuso:** limite de tentativas por IP e por conta, conferência de origem e validação de toda entrada.
- **Auditoria:** registro de quem criou, alterou ou visualizou cada atendimento.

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
- Não há recuperação de senha nem mais de um usuário por funerária.
- O limite de tentativas fica na memória e vale para uma única instância da API.
