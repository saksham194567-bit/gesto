# GitHub Setup and CI

## What GitHub provides here

GitHub is used for source control and free CI verification. It does not provide a durable production runtime for this SQLite application by itself.

## Repository setup

```powershell
git init
git branch -M main
git add .
git commit -m "Initial Gesto workspace"
git remote add origin https://github.com/YOUR_USER/YOUR_REPOSITORY.git
git push -u origin main
```

Do not commit:

- `.env`, `.env.local`, `.env.production`
- `data/gesto.db`
- `backups/`
- session/email credentials
- API keys or SMTP passwords

The repository `.gitignore` should exclude these before the first commit.

## CI

The workflow in `.github/workflows/ci.yml` runs:

- npm dependency installation
- TypeScript validation
- Unit/integration Vitest tests
- Production build

CI must run with a test SQLite database and console email transport. It must not run migrations against a real production database or contain production secrets.

## GitHub Actions secrets

Do not add any secrets unless a deployment workflow is deliberately configured. For CI, keep the database test-only and use environment fallbacks.

Before public release:

- Review Git history for accidental database/password/API-key commits
- Rotate any secret that was ever committed
- Protect `main` with required CI checks
- Keep the default branch up to date

## Hosting later

GitHub Pages cannot host Next.js server routes or SQLite APIs. A later host will need to run Node, keep persistent SQLite disk and provide HTTPS/email delivery.
