import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

// Seed is intentionally opt-in. It requires a server-side compiled runtime,
// so this script is a guarded placeholder in source-only checkouts until the
// TypeScript seed service is added. Never seed production databases implicitly.
const envEmail = process.env.SEED_USER_EMAIL;
const envPassword = process.env.SEED_USER_PASSWORD;

if (!envEmail && !envPassword) {
  console.log("No seed requested. Set SEED_USER_EMAIL and SEED_USER_PASSWORD to create a demo account.");
  process.exit(0);
}

if (process.env.NODE_ENV === "production") {
  throw new Error("Refusing to seed in production. Use an explicit migration or test fixture instead.");
}

if (!envEmail || !envPassword) {
  throw new Error("SEED_USER_EMAIL and SEED_USER_PASSWORD must both be set.");
}

throw new Error(
  `Seed requested for ${envEmail}, but scripts/seed.mjs is not implemented yet. This is an intentional safety guard; add fixture creation to scripts/seed.mjs before running db:seed.`,
);
