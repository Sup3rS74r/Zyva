import express, { type Express } from "express";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import pinoHttp from "pino-http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import router from "./routes/index.js";
import { trackSiteAccess } from "./routes/admin_analytics.js";
import { logger } from "./lib/logger.js";
import { ensureDatabaseSchema } from "@workspace/db";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app: Express = express();

// Necessário atrás de reverse proxy (Spaceship LiteSpeed/Passenger, Cloudflare, Railway)
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

// Aplicar Helmet para definir cabeçalhos de segurança HTTP recomendados
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        imgSrc: ["'self'", "data:", "blob:"],
        connectSrc: ["'self'", "https://*"],
      },
    },
  })
);

// Configuração segura de CORS
const allowedOrigins = process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(",") : [];
app.use(
  cors({
    origin: process.env.NODE_ENV === "production" && allowedOrigins.length > 0 ? allowedOrigins : true,
  })
);

app.use(express.json({ limit: "25mb" }));
app.use(express.urlencoded({ extended: true, limit: "25mb" }));

// Limitação de taxa de requisição para proteger contra abusos
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  limit: 200, // Limita cada IP a 200 requisições por janela
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Muitas requisições",
    message: "Limite de requisições excedido. Tente novamente mais tarde.",
  },
});

app.use("/api", apiLimiter);
app.use("/api", async (req, _res, next) => {
  if (req.path === "/healthz") return next();
  try {
    await ensureDatabaseSchema();
    next();
  } catch (err) {
    logger.error({ err }, "Failed to ensure database schema");
    next(err);
  }
});
app.use("/api", trackSiteAccess);
app.use("/api", router);

if (process.env.NODE_ENV === "production" && !process.env.VERCEL) {
  const candidatePublicDirs = [
    process.env.PUBLIC_DIR ? path.resolve(process.env.PUBLIC_DIR) : null,
    path.resolve(__dirname, "../public"),
    path.resolve(__dirname, "./public"),
    path.resolve(__dirname, "../../kwanzavisa/dist/public"),
  ].filter((dir): dir is string => Boolean(dir));

  const publicDir = candidatePublicDirs.find((dir) =>
    fs.existsSync(path.join(dir, "index.html")),
  );

  if (publicDir) {
    app.use(express.static(publicDir));

    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(publicDir, "index.html"));
    });
  } else {
    logger.warn({ candidatePublicDirs }, "Frontend build directory not found; serving API only");
  }
}

export default app;

