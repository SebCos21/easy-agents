import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  // La CSP no permite "data:" en fuentes: cada archivo va aparte.
  build: { assetsInlineLimit: 0 },
  server: { port: 1420, strictPort: true },
});
