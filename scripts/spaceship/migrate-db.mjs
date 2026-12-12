import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const backupsDir = path.join(repoRoot, "db-backups");

// Usa o pacote `pg` já instalado em lib/db (ou diretamente em node_modules/.pnpm)
function loadPg() {
  try {
    const dbRequire = createRequire(path.join(repoRoot, "lib", "db", "package.json"));
    return dbRequire("pg");
  } catch {
    const pnpmDir = path.join(repoRoot, "node_modules", ".pnpm");
    if (fs.existsSync(pnpmDir)) {
      const pgEntry = fs.readdirSync(pnpmDir).find((name) => name.startsWith("pg@"));
      if (pgEntry) {
        const pgPkg = path.join(pnpmDir, pgEntry, "node_modules", "pg", "package.json");
        const directRequire = createRequire(pgPkg);
        return directRequire("./lib/index.js");
      }
    }
    throw new Error("Pacote 'pg' não encontrado. Execute 'pnpm install' na raiz do projeto.");
  }
}

const { Client } = loadPg();

// Schema completo equivalente a lib/db/src/schema/*
const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS "orders" (
  "id" text PRIMARY KEY NOT NULL,
  "sequence_number" integer NOT NULL,
  "name" text NOT NULL,
  "email" text NOT NULL,
  "whatsapp" text NOT NULL,
  "service" text NOT NULL,
  "platform" text,
  "amount_usd" numeric(12, 2),
  "amount_eur" numeric(12, 2),
  "amount_kwanza" numeric(14, 2),
  "currency" text,
  "description" text,
  "destination_country" text,
  "recipient_name" text,
  "message" text,
  "status" text DEFAULT 'pendente' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_sequence" (
  "id" serial PRIMARY KEY NOT NULL,
  "year" integer NOT NULL,
  "last_number" integer DEFAULT 0 NOT NULL
);

CREATE TABLE IF NOT EXISTS "exchange_rates" (
  "id" serial PRIMARY KEY NOT NULL,
  "currency" text NOT NULL,
  "rate" numeric(12, 2) NOT NULL,
  "previous_rate" numeric(12, 2),
  "changed_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_notes" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" text NOT NULL,
  "note" text NOT NULL,
  "changed_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_status_history" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" text NOT NULL,
  "from_status" text,
  "to_status" text NOT NULL,
  "changed_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_costs" (
  "id" serial PRIMARY KEY NOT NULL,
  "order_id" text NOT NULL UNIQUE,
  "cost_kwanza" numeric(14, 2),
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "client_notes" (
  "id" serial PRIMARY KEY NOT NULL,
  "email" text NOT NULL UNIQUE,
  "note" text DEFAULT '' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "balances" (
  "id" serial PRIMARY KEY NOT NULL,
  "account" text NOT NULL UNIQUE,
  "currency" text NOT NULL,
  "balance" numeric(14, 2) DEFAULT '0' NOT NULL,
  "updated_by" text DEFAULT 'admin' NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "balance_history" (
  "id" serial PRIMARY KEY NOT NULL,
  "account" text NOT NULL,
  "currency" text NOT NULL,
  "previous_balance" numeric(14, 2),
  "new_balance" numeric(14, 2) NOT NULL,
  "updated_by" text DEFAULT 'admin' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
`;

const TABLES = [
  { name: "orders", hasSerialId: false, conflictColumn: "id" },
  { name: "order_sequence", hasSerialId: true, conflictColumn: "id" },
  { name: "exchange_rates", hasSerialId: true, conflictColumn: "id" },
  { name: "order_notes", hasSerialId: true, conflictColumn: "id" },
  { name: "order_status_history", hasSerialId: true, conflictColumn: "id" },
  { name: "order_costs", hasSerialId: true, conflictColumn: "order_id" },
  { name: "client_notes", hasSerialId: true, conflictColumn: "email" },
  { name: "balances", hasSerialId: true, conflictColumn: "account" },
  { name: "balance_history", hasSerialId: true, conflictColumn: "id" },
];

function parseArgs(argv) {
  const args = {
    exportOnly: argv.includes("--export-only"),
    initOnly: argv.includes("--init-only"),
    fromBackup: null,
    help: argv.includes("--help") || argv.includes("-h"),
  };
  const fromIdx = argv.indexOf("--from-backup");
  if (fromIdx !== -1 && argv[fromIdx + 1]) {
    args.fromBackup = argv[fromIdx + 1];
  }
  return args;
}

function printUsage() {
  console.log(`
KwanzaVisa — Script de Backup e Migração PostgreSQL (Railway -> Novo Banco)

Modos de uso (PowerShell):

  1) Backup + Migração direta (Railway -> Neon / Supabase / PostgreSQL remoto):
     $env:SOURCE_DATABASE_URL="postgresql://...railway..."
     $env:TARGET_DATABASE_URL="postgresql://...neon-ou-supabase..."
     node ./scripts/spaceship/migrate-db.mjs

  2) Apenas fazer backup do Railway (gera .json e .sql em db-backups/):
     $env:SOURCE_DATABASE_URL="postgresql://...railway..."
     node ./scripts/spaceship/migrate-db.mjs --export-only

  3) Restaurar a partir de um backup .json já salvo:
     $env:TARGET_DATABASE_URL="postgresql://...novo-banco..."
     node ./scripts/spaceship/migrate-db.mjs --from-backup db-backups/railway-backup-XXXX.json

  4) Apenas criar todas as tabelas em um banco PostgreSQL novo/vazio:
     $env:TARGET_DATABASE_URL="postgresql://...novo-banco..."
     node ./scripts/spaceship/migrate-db.mjs --init-only
`);
}

function buildClientConfig(connectionString) {
  let useSsl = false;
  try {
    const parsed = new URL(connectionString);
    const isLocal =
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "::1";
    const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
    useSsl = !isLocal && sslMode !== "disable";
  } catch {
    useSsl = false;
  }

  return {
    connectionString,
    ssl: useSsl ? { rejectUnauthorized: false } : false,
    connectionTimeoutMillis: 15_000,
  };
}

function escapeSqlLiteral(val) {
  if (val === null || val === undefined) return "NULL";
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "NULL";
  if (typeof val === "boolean") return val ? "TRUE" : "FALSE";
  if (val instanceof Date) return `'${val.toISOString().replace(/'/g, "''")}'`;
  return `'${String(val).replace(/'/g, "''")}'`;
}

function generateSqlDump(data) {
  const lines = [
    "-- KwanzaVisa PostgreSQL Backup",
    `-- Gerado em: ${new Date().toISOString()}`,
    "BEGIN;",
    SCHEMA_DDL.trim(),
    "",
  ];

  for (const table of TABLES) {
    const rows = data[table.name] ?? [];
    if (rows.length === 0) continue;

    lines.push(`-- Tabela: ${table.name} (${rows.length} registros)`);
    for (const row of rows) {
      const cols = Object.keys(row);
      const colList = cols.map((c) => `"${c}"`).join(", ");
      const valList = cols.map((c) => escapeSqlLiteral(row[c])).join(", ");
      lines.push(
        `INSERT INTO "${table.name}" (${colList}) VALUES (${valList}) ON CONFLICT ("${table.conflictColumn}") DO NOTHING;`,
      );
    }

    if (table.hasSerialId) {
      lines.push(
        `SELECT setval(pg_get_serial_sequence('"${table.name}"', 'id'), COALESCE((SELECT MAX("id") FROM "${table.name}"), 1), (SELECT COUNT(*) > 0 FROM "${table.name}"));`,
      );
    }
    lines.push("");
  }

  lines.push("COMMIT;");
  return lines.join("\n") + "\n";
}

function timestampSlug() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

async function exportFromSource(sourceUrl) {
  console.log("Conectando ao banco de ORIGEM (Railway)...");
  const client = new Client(buildClientConfig(sourceUrl));
  await client.connect();

  const data = {};
  try {
    for (const table of TABLES) {
      const existsRes = await client.query(
        `SELECT to_regclass($1) AS tbl`,
        [`public."${table.name}"`],
      );
      if (!existsRes.rows[0]?.tbl) {
        console.log(`  - ${table.name}: tabela não existe na origem (pulando)`);
        data[table.name] = [];
        continue;
      }

      const orderClause = table.hasSerialId ? `ORDER BY "id" ASC` : `ORDER BY "created_at" ASC`;
      const res = await client.query(`SELECT * FROM "${table.name}" ${orderClause}`);
      data[table.name] = res.rows;
      console.log(`  - ${table.name}: ${res.rows.length} registros lidos`);
    }
  } finally {
    await client.end();
  }

  fs.mkdirSync(backupsDir, { recursive: true });
  const slug = timestampSlug();
  const jsonPath = path.join(backupsDir, `railway-backup-${slug}.json`);
  const sqlPath = path.join(backupsDir, `railway-backup-${slug}.sql`);

  fs.writeFileSync(
    jsonPath,
    JSON.stringify({ exportedAt: new Date().toISOString(), tables: data }, null, 2),
    "utf8",
  );
  fs.writeFileSync(sqlPath, generateSqlDump(data), "utf8");

  console.log("\nBackups locais salvos com segurança:");
  console.log(`  JSON: ${jsonPath}`);
  console.log(`  SQL:  ${sqlPath}`);

  return data;
}

async function importIntoTarget(targetUrl, data) {
  console.log("\nConectando ao banco de DESTINO...");
  const client = new Client(buildClientConfig(targetUrl));
  await client.connect();

  try {
    console.log("Garantindo que todas as tabelas existem no destino...");
    await client.query(SCHEMA_DDL);

    await client.query("BEGIN");
    for (const table of TABLES) {
      const rows = data[table.name] ?? [];
      for (const row of rows) {
        const cols = Object.keys(row);
        const colList = cols.map((c) => `"${c}"`).join(", ");
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(", ");
        const values = cols.map((c) => row[c]);
        await client.query(
          `INSERT INTO "${table.name}" (${colList}) VALUES (${placeholders}) ON CONFLICT ("${table.conflictColumn}") DO NOTHING`,
          values,
        );
      }

      if (table.hasSerialId) {
        await client.query(
          `SELECT setval(pg_get_serial_sequence('"${table.name}"', 'id'), COALESCE((SELECT MAX("id") FROM "${table.name}"), 1), (SELECT COUNT(*) > 0 FROM "${table.name}"))`,
        );
      }
    }
    await client.query("COMMIT");

    console.log("\nVerificação final (Origem vs Destino):");
    console.log("--------------------------------------------------");
    for (const table of TABLES) {
      const sourceCount = (data[table.name] ?? []).length;
      const targetRes = await client.query(`SELECT COUNT(*)::int AS count FROM "${table.name}"`);
      const targetCount = targetRes.rows[0].count;
      const status = targetCount >= sourceCount ? "OK" : "ATENCAO";
      console.log(
        `  ${table.name.padEnd(22)} | origem: ${String(sourceCount).padStart(5)} | destino: ${String(targetCount).padStart(5)} | ${status}`,
      );
    }
    console.log("--------------------------------------------------");
    console.log("Migração concluída com sucesso!");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    await client.end();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printUsage();
    return;
  }

  const sourceUrl = process.env.SOURCE_DATABASE_URL?.trim();
  const targetUrl = process.env.TARGET_DATABASE_URL?.trim();

  if (args.initOnly) {
    if (!targetUrl) {
      console.error("Erro: defina TARGET_DATABASE_URL para inicializar o banco.");
      printUsage();
      process.exit(1);
    }
    const emptyData = Object.fromEntries(TABLES.map((t) => [t.name, []]));
    await importIntoTarget(targetUrl, emptyData);
    return;
  }

  let data;

  if (args.fromBackup) {
    const backupFile = path.resolve(repoRoot, args.fromBackup);
    if (!fs.existsSync(backupFile)) {
      console.error(`Ficheiro de backup não encontrado: ${backupFile}`);
      process.exit(1);
    }
    console.log(`Carregando backup local: ${backupFile}`);
    const parsed = JSON.parse(fs.readFileSync(backupFile, "utf8"));
    data = parsed.tables;
  } else {
    if (!sourceUrl) {
      console.error("Erro: defina SOURCE_DATABASE_URL (URL pública do PostgreSQL no Railway).");
      printUsage();
      process.exit(1);
    }
    data = await exportFromSource(sourceUrl);
  }

  if (args.exportOnly) {
    console.log("\nModo --export-only finalizado. Pode importar o arquivo .sql no phpPgAdmin ou restaurar depois com --from-backup.");
    return;
  }

  if (!targetUrl) {
    console.error("\nErro: defina TARGET_DATABASE_URL (URL do novo PostgreSQL) ou use --export-only.");
    printUsage();
    process.exit(1);
  }

  await importIntoTarget(targetUrl, data);
}

main().catch((err) => {
  console.error("\nFalha na migração:", err.message || err);
  process.exit(1);
});
