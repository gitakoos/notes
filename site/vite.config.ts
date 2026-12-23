import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: page("."),
  // (the colours and the version come from the app, one folder up)
  server: { port: 5330, strictPort: true, fs: { allow: [page("..")] } },
  build: { target: "es2022", assetsInlineLimit: 0, rolldownOptions: { input: { main: page("index.html"), privacy: page("privacy/index.html") } } },
});
