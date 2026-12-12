import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "../..");
const deployDir = path.join(repoRoot, "deploy-spaceship");
const zipPath = path.join(repoRoot, "kwanzavisa-spaceship.zip");

const apiDistDir = path.join(repoRoot, "artifacts", "api-server", "dist");
const frontendPublicDir = path.join(repoRoot, "artifacts", "kwanzavisa", "dist", "public");

const skipBuild = process.argv.includes("--skip-build");

function runStep(cmd, args, cwd) {
  const result = spawnSync(cmd, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    console.error(`Erro ao executar: ${cmd} ${args.join(" ")}`);
    process.exit(result.status ?? 1);
  }
}

function runBuild() {
  console.log("1/4 Compilando bibliotecas, frontend e backend...");
  const ext = process.platform === "win32" ? ".cmd" : "";
  const rootTsc = path.join(repoRoot, "node_modules", ".bin", `tsc${ext}`);
  const viteBin = path.join(repoRoot, "artifacts", "kwanzavisa", "node_modules", ".bin", `vite${ext}`);

  runStep(rootTsc, ["--build"], repoRoot);
  runStep(rootTsc, ["-p", "artifacts/api-server/tsconfig.json", "--noEmit"], repoRoot);
  runStep(rootTsc, ["-p", "artifacts/kwanzavisa/tsconfig.json", "--noEmit"], repoRoot);
  runStep(viteBin, ["build"], path.join(repoRoot, "artifacts", "kwanzavisa"));
  runStep(process.execPath, [path.join(repoRoot, "artifacts", "api-server", "build.mjs")], repoRoot);
}

function assertExists(targetPath, label) {
  if (!fs.existsSync(targetPath)) {
    console.error(`Ficheiro obrigatório não encontrado (${label}): ${targetPath}`);
    process.exit(1);
  }
}

function getDirSizeBytes(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      total += getDirSizeBytes(full);
    } else {
      total += fs.statSync(full).size;
    }
  }
  return total;
}

function formatMB(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function createServerCjs() {
  return `"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

// Carrega .env na raiz da app sem sobrescrever variáveis já definidas no cPanel
function loadDotEnv() {
  const envPath = path.join(__dirname, ".env");
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\\r?\\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

loadDotEnv();

if (!process.env.NODE_ENV) {
  process.env.NODE_ENV = "production";
}

const entryUrl = pathToFileURL(path.join(__dirname, "dist", "index.mjs")).href;

import(entryUrl).catch((err) => {
  console.error("[KwanzaVisa] Falha ao iniciar servidor:", err);
  process.exit(1);
});
`;
}

function createPackageJson() {
  return (
    JSON.stringify(
      {
        name: "kwanzavisa-spaceship",
        version: "1.0.0",
        private: true,
        description: "Pacote de produção KwanzaVisa para Spaceship cPanel (Setup Node.js App)",
        main: "server.cjs",
        scripts: {
          start: "node server.cjs",
        },
        engines: {
          node: ">=20",
        },
      },
      null,
      2,
    ) + "\n"
  );
}

function createEnvExample() {
  return `# =============================================================================
# KwanzaVisa — Variáveis de Ambiente para Spaceship (cPanel Setup Node.js App)
# =============================================================================
# Renomeie este ficheiro para .env na pasta da aplicação OU configure estas
# variáveis directamente na secção "Environment variables" do Setup Node.js App.
# =============================================================================

NODE_ENV=production

# URL do PostgreSQL (Neon, Supabase ou PostgreSQL local da Spaceship)
# Exemplo Neon (grátis):
# DATABASE_URL=postgresql://usuario:senha@ep-xxxx-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require
# Exemplo PostgreSQL local no cPanel:
# DATABASE_URL=postgresql://cpaneluser_dbuser:senha@127.0.0.1:5432/cpaneluser_kwanzavisa
DATABASE_URL=

# Opcional: deixe vazio para usar o parâmetro ?sslmode= da DATABASE_URL.
# Use "no-verify" se o provedor usar certificado auto-assinado, ou "false" em localhost.
DATABASE_SSL=

# Limite de conexões simultâneas (ideal para hospedagem compartilhada / plano grátis)
DB_POOL_MAX=5

# Senha do painel administrativo (/admin) — ALTERE para uma senha forte!
ADMIN_PASSWORD=

# Envio de emails via Resend
RESEND_API_KEY=
RESEND_FROM_EMAIL=KwanzaVisa <noreply@kwanzavisa.com>
ADMIN_EMAIL=
DASHBOARD_URL=https://kwanzavisa.com/admin/dashboard

# Domínios autorizados no CORS (separados por vírgula)
ALLOWED_ORIGINS=https://kwanzavisa.com,https://www.kwanzavisa.com
`;
}

function createZipArchive() {
  if (fs.existsSync(zipPath)) {
    fs.rmSync(zipPath, { force: true });
  }

  console.log("4/4 Gerando arquivo ZIP pronto para upload no cPanel...");
  if (process.platform === "win32") {
    // Usa bsdtar nativo do Windows 10/11 para gerar ZIP com barras '/' compatíveis com Linux/cPanel
    const tarResult = spawnSync("tar.exe", ["-a", "-c", "-f", zipPath, "-C", deployDir, "."], {
      stdio: "inherit",
    });
    if (tarResult.status !== 0 || !fs.existsSync(zipPath)) {
      const escapedDeployDir = deployDir.replace(/'/g, "''");
      const escapedZipPath = zipPath.replace(/'/g, "''");
      const psCommand = `$ProgressPreference = 'SilentlyContinue'; $items = Get-ChildItem -Force -LiteralPath '${escapedDeployDir}' | ForEach-Object { $_.FullName }; Compress-Archive -LiteralPath $items -DestinationPath '${escapedZipPath}' -Force`;
      execFileSync("powershell.exe", ["-NoProfile", "-Command", psCommand], {
        stdio: "inherit",
      });
    }
  } else {
    execFileSync("zip", ["-r", "-q", zipPath, "."], {
      cwd: deployDir,
      stdio: "inherit",
    });
  }
}

function main() {
  if (!skipBuild) {
    runBuild();
  } else {
    console.log("1/4 Ignorando build (--skip-build). Usando artefactos existentes...");
  }

  assertExists(path.join(apiDistDir, "index.mjs"), "backend bundle");
  assertExists(path.join(frontendPublicDir, "index.html"), "frontend build");

  console.log("2/4 Montando pasta deploy-spaceship/...");
  fs.rmSync(deployDir, { recursive: true, force: true });
  fs.mkdirSync(deployDir, { recursive: true });

  fs.cpSync(apiDistDir, path.join(deployDir, "dist"), { recursive: true });
  fs.cpSync(frontendPublicDir, path.join(deployDir, "public"), { recursive: true });

  console.log("3/4 Criando server.cjs, package.json e .env.example...");
  fs.writeFileSync(path.join(deployDir, "server.cjs"), createServerCjs(), "utf8");
  fs.writeFileSync(path.join(deployDir, "package.json"), createPackageJson(), "utf8");
  fs.writeFileSync(path.join(deployDir, ".env.example"), createEnvExample(), "utf8");

  createZipArchive();

  const dirSize = getDirSizeBytes(deployDir);
  const zipSize = fs.existsSync(zipPath) ? fs.statSync(zipPath).size : 0;

  console.log("\nPacote Spaceship criado com sucesso!");
  console.log(`- Pasta: ${deployDir} (${formatMB(dirSize)})`);
  if (zipSize > 0) {
    console.log(`- ZIP:   ${zipPath} (${formatMB(zipSize)})`);
  }
  console.log("\nProximo passo: envie o ficheiro kwanzavisa-spaceship.zip no File Manager do cPanel da Spaceship e extraia na pasta da app Node.js.");
}

main();
