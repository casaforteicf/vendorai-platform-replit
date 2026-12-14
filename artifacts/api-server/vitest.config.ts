import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // Testes de render de áudio/PDF são CPU-bound e passam dos 5 s padrão
    // quando a suíte roda em paralelo ou em container de 1 CPU.
    testTimeout: 60000,
    hookTimeout: 60000,
    env: {
      JWT_SECRET: "test-jwt-secret-for-unit-tests",
      DATABASE_URL: "postgres://localhost/test-placeholder",
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
    },
  },
});
