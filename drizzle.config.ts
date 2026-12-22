import { defineConfig } from "drizzle-kit";

try {
  process.loadEnvFile?.();
} catch {
  // .env may not exist in CI or production
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL || "postgresql://postgres:postgres@localhost:5432/twiggy_genie",
  },
});
