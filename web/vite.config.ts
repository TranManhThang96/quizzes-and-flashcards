import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // The API only accepts writes whose Origin equals QUIZZ_APP_ORIGIN, so open the
    // dev server on that exact origin: npm run dev -- --host 127.0.0.1 --port 8088 --strictPort
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
