# Gesto Operations Checklist

## Production files

- `.env.production` or `.env.local` contains production secrets
- The SQLite database is on persistent storage
- Backups are written outside the application directory
- Reverse proxy terminates TLS
- Gesto listens only on `127.0.0.1:3000`
- Systemd or another process manager restarts Gesto after failure

## Health check

```bash
curl --fail --silent --show-error https://planner.example.com/api/health
```

## Deployment

```bash
cd /opt/gesto
git pull --ff-only
npm install
npm run build
npm run db:migrate
sudo systemctl restart gesto
sudo systemctl status gesto
curl --fail https://planner.example.com/api/health
```

Use the tested release/build commit, and keep the previous release available for rollback.

## Backup

```bash
npm run db:backup
```

Verify the backup exists, is mode `600`, and opens as SQLite. Store it outside the VPS or replicate it to another provider/account.

## Restore test

1. Copy a backup to a temporary path.
2. Set `DATABASE_PATH` temporarily to that backup path.
3. Start Gesto or run migrations.
4. Verify `/api/health` and a read-only account path.
5. Remove the temporary process/database.

## Restart

```bash
sudo systemctl restart gesto
sudo systemctl status gesto
sudo journalctl -u gesto -n 200 --no-pager
```

## Rollback

1. Stop Gesto.
2. Restore the previous application build.
3. Restore the matching SQLite backup.
4. Run migrations with the restored database.
5. Start Gesto.
6. Verify health and authentication.

Do not restore an older database over a database already used by a newer schema without a tested downgrade/restore procedure.

## Monitoring

Monitor:

- HTTPS availability
- `/api/health`
- CPU and memory
- Disk usage and inode count
- Database size and growth
- Backup success and backup age
- Process restarts
- Email delivery errors
- HTTP 5xx rates
- Authentication failure spikes

## Incident basics

- Preserve logs and timestamps.
- Stop writes before database repair or restoration.
- Do not copy the live SQLite file as a backup while connections are active.
- Revoke sessions or rotate secrets if credentials may be exposed.
- Disable email transport temporarily if password-reset or verification abuse is occurring.
- Restore from the newest known-good backup only after impact is understood.
