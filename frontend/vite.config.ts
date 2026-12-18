import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Прокси `/api` → backend: у dev-сервера и у `vite preview` (E2E,
// scripts/e2e.mjs). Адрес переопределяется окружением — у эфемерного
// backend E2E порт случайный; по умолчанию — локальный dev-backend.
const backendOrigin = process.env.CALENDAR_BACKEND_ORIGIN ?? "http://localhost:8080";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": {
        target: backendOrigin,
        changeOrigin: true,
      },
    },
  },
  preview: {
    proxy: {
      "/api": {
        target: backendOrigin,
        changeOrigin: true,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@call-calendar/api-client": path.resolve(__dirname, "../packages/api-client/src/index.ts"),
    },
  },
});
