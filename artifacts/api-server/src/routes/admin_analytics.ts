import { Router, type IRouter } from "express";
import { pool } from "@workspace/db";

const BOT_UA_REGEX = /bot|crawler|spider|slurp|headless|lighthouse|pingdom|uptime|curl|wget|python-requests|vercel/i;
const SESSION_DEDUPE_MS = 30 * 60 * 1000; // 1 visita contada por sessão a cada 30 min

export const publicAnalyticsRouter: IRouter = Router();

// POST /api/analytics/visit — regista visita real de páginas públicas no PostgreSQL
publicAnalyticsRouter.post("/analytics/visit", async (req, res): Promise<void> => {
  try {
    const userAgent = String(req.headers["user-agent"] ?? "");
    if (BOT_UA_REGEX.test(userAgent)) {
      res.json({ ok: true, counted: false });
      return;
    }

    const body = (req.body ?? {}) as { sessionId?: unknown; path?: unknown };
    const rawSessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
    const rawPath = typeof body.path === "string" ? body.path.trim() : "/";

    // Nunca contar rotas do painel admin ou sessões inválidas
    if (!rawSessionId || rawSessionId.length > 128 || rawPath.startsWith("/admin")) {
      res.json({ ok: true, counted: false });
      return;
    }

    const cleanPath = rawPath.slice(0, 200) || "/";
    const dedupeCutoff = new Date(Date.now() - SESSION_DEDUPE_MS);

    const existing = await pool.query<{ id: number }>(
      `SELECT "id" FROM "site_visits" WHERE "session_id" = $1 AND "visited_at" >= $2 LIMIT 1`,
      [rawSessionId, dedupeCutoff],
    );

    if (existing.rows.length > 0) {
      res.json({ ok: true, counted: false });
      return;
    }

    await pool.query(
      `INSERT INTO "site_visits" ("session_id", "path") VALUES ($1, $2)`,
      [rawSessionId, cleanPath],
    );

    res.json({ ok: true, counted: true });
  } catch (err) {
    console.error("[Analytics] Erro ao registar visita:", err);
    res.json({ ok: false, counted: false });
  }
});

const adminAnalyticsRouter: IRouter = Router();

// GET /api/admin/site-visits?period=6h|1d|7d|30d — consulta real no PostgreSQL
adminAnalyticsRouter.get("/admin/site-visits", async (req, res): Promise<void> => {
  const period = (req.query.period as string) ?? "1d";

  const periodMap: Record<string, number> = {
    "6h": 6 * 60 * 60 * 1000,
    "1d": 24 * 60 * 60 * 1000,
    "7d": 7 * 24 * 60 * 60 * 1000,
    "30d": 30 * 24 * 60 * 60 * 1000,
  };

  const durationMs = periodMap[period] ?? periodMap["1d"];
  const cutoff = new Date(Date.now() - durationMs);
  const thirtyDaysAgo = new Date(Date.now() - periodMap["30d"]);

  try {
    const [periodResult, totalResult] = await Promise.all([
      pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "site_visits" WHERE "visited_at" >= $1`,
        [cutoff],
      ),
      pool.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count FROM "site_visits" WHERE "visited_at" >= $1`,
        [thirtyDaysAgo],
      ),
    ]);

    res.json({
      count: periodResult.rows[0]?.count ?? 0,
      period,
      total: totalResult.rows[0]?.count ?? 0,
    });
  } catch (err) {
    console.error("[Analytics] Erro ao consultar visitas:", err);
    res.status(500).json({ count: 0, period, total: 0 });
  }
});

export default adminAnalyticsRouter;
