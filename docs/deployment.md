# Gesto Deployment Guide

## Deployment model

Gesto uses SQLite and is designed for **one application instance on a persistent server**. Do not run multiple replicas against the same database file. SQLite is not suitable for serverless ephemeral filesystems or horizontally scaled containers unless storage and process coordination are redesigned.

## Server requirements

- Linux VPS or dedicated server
- Node.js 20.9+
- npm
- Persistent disk volume
- HTTPS domain
- SMTP or Resend delivery
- Reverse proxy: Nginx or Caddy
- Optional process manager: systemd or PM2

## 1. Prepare the server

```bash
mkdir -p /opt/gesto /var/lib/gesto
cd /opt/gesto
npm install
npm run build
```

## 2. Configure environment

Create `.env.local` from `.env.example` and set production values:

```text
APP_URL=https://planner.example.com
DATABASE_PATH=/var/lib/gesto/gesto.db
EMAIL_TRANSPORT=resend
RESEND_API_KEY=re_...
EMAIL_FROM=Gesto <no-reply@example.com>
COOKIE_SECURE=1
NODE_ENV=production
```

SMTP alternative:

```text
EMAIL_TRANSPORT=smtp
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=...
SMTP_PASS=...
EMAIL_FROM=Gesto <no-reply@example.com>
```

Never use `EMAIL_TRANSPORT=console` in production.

## 3. Run migrations

```bash
npm run db:migrate
```

`npm run start` and `npm run build` also run migrations.

## 4. Run as a service

A systemd unit is provided at `deploy/gesto.service.example`. Copy and adapt it after placing the application in `/opt/gesto`.

```bash
sudo cp deploy/gesto.service.example /etc/systemd/system/gesto.service
sudo systemctl daemon-reload
sudo systemctl enable gesto
sudo systemctl start gesto
sudo systemctl status gesto
```

## 5. Put it behind HTTPS

The application listens on port 3000 by default. Do not expose the Node process to the internet directly.

The example Nginx config is `deploy/nginx.conf.example`.

Minimum security:

- Enforce HTTPS
- Proxy `/` to `127.0.0.1:3000`
- Disable direct public access to port 3000
- Forward `Host`, `X-Forwarded-Proto`, `X-Forwarded-Host`, `X-Forwarded-For`

## 6. Verify

- `GET /api/health`
- Registration, verification and login
- Password reset
- Cross-user isolation with two accounts
- Task/calendar/habit/goal/note/mind-map CRUD
- Export and delete-account flows
- Mobile and desktop layouts
- Backup restoration

## Backups

Use `scripts/backup-db.mjs` for a consistent SQLite backup. Do not copy the live `.db` file while writes are in progress.

```bash
npm run db:backup
```

Configure the destination with:

```text
GESTO_BACKUP_DIR=/var/backups/gesto
```

Test restoration periodically by copying a backup to a temporary database path and running migrations/health checks against it.

## Rollback

1. Stop Gesto.
2. Restore the known-good SQLite backup.
3. Restore the known-good application build or Git commit.
4. Run migrations.
5. Start Gesto.
6. Verify `/api/health` and login.

## Horizontal scaling

Not supported with this SQLite design. For multiple instances or serverless deployment, migrate persistence to PostgreSQL and session storage, use shared object storage, and redesign migrations, backups and offline synchronization.
