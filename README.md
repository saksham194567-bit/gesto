# Gesto

**Plan with purpose. Move with intent.**

Gesto is a local-first, multi-user personal productivity workspace built with Next.js, React, SQLite and TypeScript. It includes tasks, a timezone-aware calendar, habits, goals, notes, mind maps, analytics and account/security settings. Gesto has no AI features, chat, recommendations or third-party AI integrations.

## What Gesto includes

- A real dashboard with persisted focus, habits, goals and recent activity
- Calendar day, 3-day, week, month and agenda views with recurring-event support
- Tasks with priorities, due dates, categories, recurrence and bulk actions
- Binary and quantitative habits with entry corrections and streak calculations
- Goals with milestones, numeric targets and task links
- Notes with tags, pins, autosave and Markdown export
- Mind maps with nodes, notes, branches, pan/zoom and persisted layout views
- Range-based analytics calculated entirely from the account's own records
- Profile, preferences, sessions, password, data export and account deletion
- A per-user IndexedDB cache and idempotent offline outbox

## Requirements

- Node.js 20.9 or newer
- npm
- A supported platform for `better-sqlite3` native modules
- SQLite is used directly; PostgreSQL and Docker are not required

## Setup

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open `http://localhost:3000`. The development server runs migrations before starting Next.js.

For a clean production-style run:

```powershell
npm run build
npm run start
```

## Environment

Copy `.env.example` to `.env.local` and set:

- `APP_URL` — public origin used in verification/reset links
- `DATABASE_PATH` — SQLite file location, default `./data/gesto.db`
- `EMAIL_TRANSPORT` — `console`, `smtp`, `resend`, or `disabled`
- `EMAIL_FROM`, `SMTP_*` or `RESEND_API_KEY` — real email delivery settings
- `COOKIE_SECURE=1` — optional forced Secure session cookies

Development email transport details:

```text
EMAIL_TRANSPORT=console
```

The server stores messages in the development outbox and exposes the code in the registration/verification response in development. Production should use SMTP or Resend and should not set console transport.

## Commands

```powershell
npm run dev           # migrate + development server
npm run build         # migrate + production build
npm run start         # migrate + production server
npm run lint          # ESLint
npm run typecheck     # TypeScript
npm run test          # Vitest suite
npm run test:unit
npm run test:integration
npm run test:e2e
npm run db:migrate
npm run db:seed
npm run test:all
```

## Database and migrations

SQLite runs WAL mode and enforces foreign keys. The migration runner is `scripts/migrate.mjs`. It is safe to run repeatedly and is invoked automatically by `dev`, `build` and `start`.

Back up a live SQLite database with a consistent SQLite backup API rather than copying it while writes are in progress. Stop the app or coordinate a maintenance window, copy `DATABASE_PATH`, and verify the backup can open. Use a snapshot/volume backup in hosted deployments.

## Testing

- Unit, integration and authorization tests live in `tests/`
- Vitest is configured in `vitest.config.ts`
- Playwright configuration uses a dedicated test database and console email transport

Run `npm run test` for the backend suite. Run `npm run build` for a production Next.js build. Browser tests require Playwright browsers:

```powershell
npx playwright install
npm run test:e2e
```

## Offline behavior

Gesto caches SWR data in per-user IndexedDB stores and queues mutations while offline or when a network failure occurs. The outbox is replayed sequentially with mutation IDs. Network-only failures remain queued. Server conflict responses are removed and reported instead of retried forever.

Known limitation: the initial app shell can require connectivity, and cache freshness is not a guarantee of server correctness. Pending changes are always shown as pending until the replay succeeds.

## Security

- Passwords use scrypt
- Session identifiers are opaque and stored only as SHA-256 hashes
- Session cookies are HttpOnly and SameSite=Lax
- CSRF/Origin checks protect mutating routes
- Server-side ownership checks are required for every account data operation
- Email tokens are single-use and expire after 30 minutes
- Password reset and account deletion invalidate sessions as defined by the service
- Export and delete-account flows require authentication and verification rules defined in the API

## Architecture

- `src/app` — App Router pages and API routes
- `src/components` — shell, module views and UI primitives
- `src/lib/domain` — pure formatting and domain calculations
- `src/lib/server` — database, auth, migrations and account-owned services
- `src/lib/client` — API, SWR hooks and offline cache
- `tests` — unit and integration coverage

## Known limitations

- External-calendar providers are interfaces/placeholders only; Gesto does not claim that providers are connected or sync with a provider
- The `console` email transport is development-only
- SQLite is optimized for a single-app deployment and not a horizontally scaled database cluster
- Offline edits use an outbox for supported mutations; the UI should not be treated as an offline sync guarantee
- Playwright and seed coverage are being finalized separately if not present in the environment

## License

Gesto is a private application workspace. No third-party product branding or AI service is integrated into the application.
