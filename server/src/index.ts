import Fastify from "fastify";
import { PORT } from "./config.js";
import { registerRoutes } from "./api/routes.js";

const app = Fastify({ logger: { level: "warn" }, bodyLimit: 512 * 1024 * 1024 });
app.addContentTypeParser(["text/csv", "text/plain"], { parseAs: "string" }, (_req, body, done) => done(null, body));
registerRoutes(app);

app.listen({ port: PORT, host: "127.0.0.1" }).then(() => {
  console.log(`ChartLab API running on http://127.0.0.1:${PORT}`);
}).catch((e: unknown) => {
  const code = (e as { code?: string }).code;
  console.error(code === "EADDRINUSE"
    ? `\nERROR: Port ${PORT} is already in use. Close the other ChartLab window (or whatever uses that port) and try again.\n`
    : e);
  process.exit(1);
});
