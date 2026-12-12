import app from "./app";
import { logger } from "./lib/logger";

export default app;

if (!process.env.VERCEL) {
  const rawPort = process.env["PORT"]?.trim();
  const parsedPort = rawPort ? Number(rawPort) : 3000;
  const isNamedPipe = Boolean(rawPort && Number.isNaN(parsedPort));

  if (!isNamedPipe && (Number.isNaN(parsedPort) || parsedPort <= 0)) {
    throw new Error(`Invalid PORT value: "${rawPort}"`);
  }

  const listenTarget: number | string = isNamedPipe ? (rawPort as string) : parsedPort;

  const server = app.listen(listenTarget as number, () => {
    logger.info({ port: listenTarget, env: process.env.NODE_ENV ?? "development" }, "Server listening");
  });

  server.on("error", (err) => {
    logger.error({ err, port: listenTarget }, "Error listening on port");
    process.exit(1);
  });
}
