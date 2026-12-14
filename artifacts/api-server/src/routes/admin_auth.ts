import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";
import { sendAdminOtpEmail } from "../services/email";

const router: IRouter = Router();

// Único "slot" de OTP para o admin — chave fixa persistida no PostgreSQL (compatível com Serverless)
const ADMIN_OTP_KEY = "admin";

function generateOtp(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// POST /api/admin/login — Step 1: validar senha e enviar OTP
router.post("/admin/login", async (req, res): Promise<void> => {
  const { password } = req.body as { password?: string };
  const adminSecret = process.env.ADMIN_PASSWORD || "kwanza2025admin";

  if (!password || password !== adminSecret) {
    res.status(401).json({ error: "Senha incorrecta", message: "Credenciais de administrador inválidas" });
    return;
  }

  // Gerar e persistir OTP no banco de dados (10 minutos)
  const code = generateOtp();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

  await pool.query(
    `INSERT INTO "admin_otps" ("key", "code", "expires_at")
     VALUES ($1, $2, $3)
     ON CONFLICT ("key") DO UPDATE SET "code" = EXCLUDED."code", "expires_at" = EXCLUDED."expires_at"`,
    [ADMIN_OTP_KEY, code, expiresAt],
  );

  // Enviar por email (aguarda antes de responder para funcionar em Serverless)
  try {
    await sendAdminOtpEmail(code);
  } catch (err) {
    console.error("[2FA] Falha ao enviar email OTP:", err);
  }

  res.json({ ok: true, step: "2fa_required", message: "Código enviado para o email do administrador." });
});

// POST /api/admin/login/verify — Step 2: verificar código OTP
router.post("/admin/login/verify", async (req, res): Promise<void> => {
  const { code } = req.body as { code?: string };

  if (!code) {
    res.status(400).json({ error: "Código ausente", message: "Insira o código de verificação." });
    return;
  }

  const result = await pool.query<{ code: string; expires_at: Date }>(
    `SELECT "code", "expires_at" FROM "admin_otps" WHERE "key" = $1 LIMIT 1`,
    [ADMIN_OTP_KEY],
  );
  const stored = result.rows[0];

  if (!stored) {
    res.status(401).json({ error: "Sessão expirada", message: "Solicite um novo código de acesso." });
    return;
  }

  if (Date.now() > new Date(stored.expires_at).getTime()) {
    await pool.query(`DELETE FROM "admin_otps" WHERE "key" = $1`, [ADMIN_OTP_KEY]);
    res.status(401).json({ error: "Código expirado", message: "O código expirou. Por favor, faça login novamente." });
    return;
  }

  if (code.trim() !== stored.code) {
    res.status(401).json({ error: "Código inválido", message: "O código inserido não está correcto. Tente novamente." });
    return;
  }

  // OTP correcto — limpar e retornar token
  await pool.query(`DELETE FROM "admin_otps" WHERE "key" = $1`, [ADMIN_OTP_KEY]);
  const token = process.env.ADMIN_PASSWORD || "kwanza2025admin";

  res.json({ ok: true, token, message: "Autenticação concluída com sucesso." });
});

export default router;
