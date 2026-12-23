import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  server: { port: 5320, strictPort: true },
  // (small files as data: addresses would be refused by the page's security policy)
  build: { target: "es2022", assetsInlineLimit: 0 },
});
