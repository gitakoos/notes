import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { prerender } from "./prerender.ts";

const page = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: page("."),
  plugins: [prerender()],
  // (the app and the website can run side by side: one cache for both would break the other page)
  cacheDir: page("../node_modules/.vite-site"),
  // (the colours and the version come from the app, one folder up)
  server: { port: 5330, strictPort: true, fs: { allow: [page("..")] } },
  build: { target: "es2022", assetsInlineLimit: 0, rolldownOptions: { input: { main: page("index.html"), features: page("features/index.html"), privacy: page("privacy/index.html"), "pass-cli": page("pass-cli/index.html") } } },
});
