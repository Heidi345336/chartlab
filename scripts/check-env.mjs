// Pre-flight checks before starting. Plain JS on purpose: it must run before anything is installed.
import net from "node:net";
import fs from "node:fs";

const fail = (m) => { console.error(`\nERROR: ${m}\n`); process.exit(1); };
const [major] = process.versions.node.split(".").map(Number);
if (major < 22) fail(`ChartLab needs Node.js 22 or newer. You have ${process.versions.node}. Get it from https://nodejs.org`);
if (!fs.existsSync("node_modules")) fail("Dependencies aren't installed. Run: npm install");

const free = (port) => new Promise((res) => {
  const s = net.createServer().once("error", () => res(false)).once("listening", () => s.close(() => res(true))).listen(port, "127.0.0.1");
});
for (const [name, port] of [["API", Number(process.env.CHARTLAB_API_PORT ?? 5174)], ["web", Number(process.env.CHARTLAB_WEB_PORT ?? 5173)]]) {
  if (!(await free(port))) fail(`Port ${port} (${name}) is already in use. Is ChartLab already running in another window? Close it and try again.`);
}
