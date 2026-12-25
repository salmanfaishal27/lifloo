import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  oxc: { jsx: { runtime: "automatic" } }, // tsconfig memakai jsx "preserve" (untuk Next)
  test: { include: ["lib/**/*.test.ts"], environment: "node" },
});
