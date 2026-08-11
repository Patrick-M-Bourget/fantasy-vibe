import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    // Claude Code worktrees (isolation:"worktree") live under .claude/worktrees,
    // nested inside this repo -- without excluding it, vitest's default glob
    // picks up duplicate copies of every *.test.ts file from any worktree
    // checkout that happens to exist on disk while a background agent is running.
    exclude: [...configDefaults.exclude, ".claude/**"],
  },
});
