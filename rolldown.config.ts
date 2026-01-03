import { defineConfig } from "rolldown";

export default defineConfig({
  input: "src/index.ts",
  output: {
    file: "dist/index.js",
    format: "esm",
  },
  platform: "node",
  external: ["ws", "better-sqlite3"],
  tsconfig: "tsconfig.json",
});
