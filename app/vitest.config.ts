import { createHash } from "node:crypto";
import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(path.join(import.meta.dirname, "migrations"));
      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: { bindings: { TEST_MIGRATIONS: migrations, RESEND_API_KEY: "test-key", OWNER_KEY_HASH: createHash("sha256").update("test-owner-key").digest("hex") } },
      };
    }),
  ],
  test: { setupFiles: ["./test/apply-migrations.ts"] },
});
