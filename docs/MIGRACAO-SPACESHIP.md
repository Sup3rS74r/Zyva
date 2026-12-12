# Guia Completo de Migração: Railway → Spaceship (Hospedagem Compartilhada cPanel)

Este guia explica passo a passo como migrar o **KwanzaVisa** (site + API + banco de dados PostgreSQL) do **Railway** para a **Hospedagem Compartilhada da Spaceship (cPanel)** com custo mínimo (e banco PostgreSQL gratuito).

---

## Resumo do que já foi preparado no projeto

1. **Compatibilidade com cPanel / Phusion Passenger:**
   - `artifacts/api-server/src/index.ts`: aceita `PORT` padrão ou socket/pipe do Passenger sem dar erro.
   - `artifacts/api-server/src/app.ts`: adicionado `trust proxy` (para Cloudflare/LiteSpeed/Passenger) e detecção automática da pasta `public/` compilada.
   - `lib/db/src/index.ts`: suporte flexível a SSL (`DATABASE_SSL`) e pool otimizado (`DB_POOL_MAX=5`) para hospedagem compartilhada.
2. **Empacotador automático para Spaceship:**
   - `scripts/spaceship/build-package.mjs` gera a pasta `deploy-spaceship/` e o ficheiro **`kwanzavisa-spaceship.zip`** (~2 MB), com tudo compilado (frontend + backend empacotado + `server.cjs`). **Não precisa rodar `npm install` ou `pnpm` no servidor da Spaceship!**
3. **Script de backup e migração de dados do Railway:**
   - `scripts/spaceship/migrate-db.mjs` faz backup local (`.json` + `.sql`) e copia todas as 9 tabelas do PostgreSQL do Railway para o novo banco, sem precisar instalar `pg_dump` nem `psql` no Windows.

---

## Passo 1 — Fazer backup imediato do PostgreSQL no Railway (FAÇA ISTO PRIMEIRO!)

Antes que o Railway suspenda ou apague o banco, salve uma cópia local dos seus dados:

1. Acesse o painel do **Railway** → clique no serviço **Postgres** → aba **Variables** (ou **Connect**).
2. Copie o valor da variável **`DATABASE_PUBLIC_URL`** (a URL **pública**, que tem algo como `...proxy.rlwy.net:PORTA/...` — **não** use a `.railway.internal`).
3. No PowerShell, dentro da pasta `C:\Users\NovoUsuario\Documents\Projetos\kwanzavisa`, execute:

```powershell
$env:SOURCE_DATABASE_URL="COLE_AQUI_A_DATABASE_PUBLIC_URL_DO_RAILWAY"
node ./scripts/spaceship/migrate-db.mjs --export-only
```

Isso vai criar dois arquivos na pasta `db-backups/` (ignorada pelo Git):
- `db-backups/railway-backup-AAAAAMMDD-HHMMSS.json` (usado para restaurar automaticamente)
- `db-backups/railway-backup-AAAAAMMDD-HHMMSS.sql` (usado caso queira importar manualmente no phpPgAdmin)

---

## Passo 2 — Escolher e criar o novo banco PostgreSQL

A hospedagem compartilhada da Spaceship vem sempre com MySQL/MariaDB; nem todos os planos/servidores têm PostgreSQL ativado no cPanel. Você tem duas opções:

### Opção A (Recomendada — 100% Grátis): Neon.tech
1. Crie uma conta gratuita em [neon.tech](https://neon.tech) (plano Free: 0,5 GB, sem cartão de crédito).
2. Crie um novo projeto (ex: `kwanzavisa`) na região mais próxima da sua hospedagem Spaceship (geralmente **US East** se sua hospedagem Spaceship estiver nos EUA).
3. Clique em **Connect** e copie a **Connection String** (marque a opção **Connection pooling** — a URL termina com `-pooler...neon.tech/neondb?sslmode=require`).

> **IMPORTANTE na Spaceship (para Neon ou Supabase):**
> A hospedagem compartilhada bloqueia portas de saída por padrão. Para o site na Spaceship conseguir falar com o Neon:
> 1. Acesse o **Spaceship Hosting Manager** → clique em **Manage** no seu plano de hospedagem.
> 2. Vá em **Advanced** → **Outgoing port management**.
> 3. Adicione uma regra liberando a porta **`5432`** (para Neon) ou **`6543`** (se usar Supabase Pooler).

### Opção B: PostgreSQL local no cPanel da Spaceship (se disponível no seu plano)
1. Abra o **cPanel** na Spaceship e procure por **PostgreSQL Databases** na secção **Databases**.
2. Se existir:
   - Crie o banco de dados (ex: `usuario_kwanzavisa`) e um utilizador com senha forte.
   - Vincule o utilizador ao banco com **All Privileges**.
   - Abra o **phpPgAdmin** no cPanel, selecione o banco criado, clique em **SQL** e importe o arquivo `db-backups/railway-backup-XXXX.sql` gerado no Passo 1.
   - A sua `DATABASE_URL` será:
     ```
     postgresql://usuario_dbuser:SUA_SENHA@127.0.0.1:5432/usuario_kwanzavisa
     ```
     (e defina `DATABASE_SSL=false`).

---

## Passo 3 — Migrar os dados para o novo PostgreSQL (Opção A: Neon/Supabase)

No PowerShell, na pasta `kwanzavisa`, execute:

```powershell
# Se já fez o backup no Passo 1 (substitua pelo nome real do arquivo em db-backups/):
$env:TARGET_DATABASE_URL="COLE_AQUI_A_URL_DO_NEON"
node ./scripts/spaceship/migrate-db.mjs --from-backup db-backups/railway-backup-XXXXXXXX-XXXXXX.json
```

*(Ou faça backup + migração de uma só vez definindo `$env:SOURCE_DATABASE_URL` e `$env:TARGET_DATABASE_URL` e rodando `node ./scripts/spaceship/migrate-db.mjs`.)*

Ao final, o script mostra uma tabela comparando **Origem vs Destino** para todas as 9 tabelas (`orders`, `order_sequence`, `exchange_rates`, `order_notes`, `order_status_history`, `order_costs`, `client_notes`, `balances`, `balance_history`). Confirme que todas aparecem como **`OK`**.

---

## Passo 4 — Subir o site no cPanel da Spaceship

O arquivo **`kwanzavisa-spaceship.zip`** já foi gerado na raiz do projeto (ou você pode regerá-lo sempre que atualizar o site rodando `node ./scripts/spaceship/build-package.mjs`).

### 4.1 Enviar os arquivos via File Manager
1. No **cPanel da Spaceship**, abra **File Manager**.
2. Na pasta inicial do seu usuário (`/home/SEU_USUARIO`), crie uma nova pasta chamada **`kwanzavisa`** (fora da `public_html` — isso é mais seguro para aplicações Node.js).
3. Entre na pasta `kwanzavisa`, clique em **Upload** e envie o arquivo **`kwanzavisa-spaceship.zip`** (~2 MB).
4. Clique com o botão direito no `.zip` → **Extract** (na própria pasta `kwanzavisa`).
5. Confirme que dentro de `kwanzavisa/` apareceram: `server.cjs`, `package.json`, `.env.example`, `dist/` e `public/`. (Pode apagar o `.zip` depois de extrair.)

### 4.2 Configurar as Variáveis de Ambiente (`.env`)
Na pasta `kwanzavisa` no File Manager:
1. Renomeie `.env.example` para **`.env`** (clique em *Settings* no canto superior direito do File Manager e marque *Show Hidden Files* se não aparecer).
2. Edite o arquivo **`.env`** e preencha os valores reais (você pode copiar os valores atuais do painel do Railway → Variables):

```env
NODE_ENV=production
DATABASE_URL=postgresql://...sua-url-do-neon-ou-spaceship...
DATABASE_SSL=
DB_POOL_MAX=5
ADMIN_PASSWORD=SUA_SENHA_ADMIN_FORTE
RESEND_API_KEY=re_xxxxxxxxxxxx
RESEND_FROM_EMAIL=KwanzaVisa <noreply@kwanzavisa.com>
ADMIN_EMAIL=seu-email@dominio.com
DASHBOARD_URL=https://kwanzavisa.com/admin/dashboard
ALLOWED_ORIGINS=https://kwanzavisa.com,https://www.kwanzavisa.com
```

> **Dica:** Você também pode cadastrar essas mesmas variáveis diretamente na secção **Environment variables** do *Setup Node.js App*.

### 4.3 Criar a aplicação no "Setup Node.js App"
1. No cPanel, vá na secção **Software** → **Setup Node.js App**.
2. Clique em **Create Application** e preencha:
   - **Node.js version:** `22.x` (ou `20.x` / `24.x`, a mais recente disponível >= 20)
   - **Application mode:** `Production`
   - **Application root:** `kwanzavisa`
   - **Application URL:** selecione `kwanzavisa.com` (deixe o caminho após a `/` vazio)
   - **Application startup file:** `server.cjs`
3. Clique em **Create**.
4. **NÃO precisa clicar em "Run NPM Install"** — todas as dependências do servidor já estão empacotadas em `dist/index.mjs`.
5. Clique em **Restart**.

---

## Passo 5 — Apontar o domínio no Cloudflare para a Spaceship

Como seu domínio `kwanzavisa.com` está no **Cloudflare** (e usa **Resend** para emails):

1. No painel da Spaceship (cPanel → barra lateral direita *Shared IP Address* ou Hosting Manager), copie o **IP do servidor** da sua hospedagem.
2. No **Cloudflare** → **DNS** → **Records**:
   - Altere o registo `A` (ou remova o `CNAME` antigo do Railway e crie um registo `A`) para `@` (`kwanzavisa.com`) apontando para o **IP da Spaceship**.
   - Altere o registo `www` para `CNAME` → `kwanzavisa.com` (ou `A` → IP da Spaceship).
   - **NÃO APAGUE** os registos do Resend (`resend._domainkey`, `TXT` SPF, `MX`), para os emails continuarem funcionando normalmente!
3. No cPanel da Spaceship, verifique em **SSL/TLS Status** que o certificado AutoSSL está ativo para `kwanzavisa.com` (no Cloudflare, use modo SSL **Full** ou **Full (strict)**).

---

## Passo 6 — Testar tudo antes de cancelar o Railway

1. Acesse `https://kwanzavisa.com/api/healthz` → deve retornar `{"status":"ok"}`.
2. Acesse `https://kwanzavisa.com/` → verifique se o site carrega normalmente e o simulador de câmbio busca a taxa do banco.
3. Acesse `https://kwanzavisa.com/admin` → faça login e confira em **Pedidos**, **Clientes**, **Câmbio** e **Saldos** se todos os dados antigos do Railway estão lá.
4. Faça um pedido de teste para confirmar que o email de confirmação chega via Resend.
5. Só depois de confirmar tudo funcionando 100%, pode desligar/encerrar o projeto no Railway.

---

## Como atualizar o site no futuro

Sempre que fizer alterações no código no seu computador:

1. Gere o novo pacote ZIP:
   ```powershell
   node ./scripts/spaceship/build-package.mjs
   ```
2. Envie `kwanzavisa-spaceship.zip` para a pasta `kwanzavisa` no File Manager da Spaceship e clique em **Extract** (sobrescrevendo os arquivos — o seu `.env` **não** será sobrescrito!).
3. Vá em **Setup Node.js App** → clique em **Restart**.
