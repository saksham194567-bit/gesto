// Environment for the Vitest suites. Each test file creates its own isolated
// in-memory database, so nothing here points at real data.
process.env.EMAIL_TRANSPORT = "console";
process.env.APP_URL = "http://localhost:3000";
process.env.DATABASE_PATH = ":memory:";
