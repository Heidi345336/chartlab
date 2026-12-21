import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { cloudflare } from "@cloudflare/vite-plugin";

const api = `http://127.0.0.1:${process.env.CHARTLAB_API_PORT ?? 5174}`;
export default defineConfig({
  plugins: [react(), cloudflare()],
  server: { port: Number(process.env.CHARTLAB_WEB_PORT ?? 5173), strictPort: true, open: process.env.CHARTLAB_NO_OPEN ? false : "/", proxy: { "/api": api } },
});
