# CampusVote backend

Express + TypeScript + MySQL. This repository contains the API, database schema and migrations, local hosting scripts, and isolated regression tests.

## Quick start (Windows)

Requirements: Node.js 24 with npm, MySQL 8.0, a restricted application DB user, and optionally cloudflared for public HTTPS.

1. Run `npm ci`.
2. Copy `.env.example` to `.env` (or `.env.local`). Replace placeholders privately. Generate independent JWT and admin secrets, e.g. `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Do not rotate live secrets unnecessarily.
3. Create the empty database and restricted application account using MySQL Workbench as the authorized DB administrator. The app runs its own schema/migrations on startup. Grant the app access only to its own database, not global administrator access.
4. Start MySQL and run `npm run local:start` from the repository root.
5. Verify `http://127.0.0.1:3000/api/health` and `http://127.0.0.1:3000/api/health/database`.

For frontend development, set NODE_ENV=development using a separate ignored .env and use `npm run dev`. For hosting a real event, use the compiled server, keep the MySQL and API ports bound to loopback, and do not run migrations/restarts during active voting unless planned.

## Public HTTPS via Cloudflare Tunnel

Install cloudflared from [Cloudflare's official installation page](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/). Configure a named tunnel whose public API hostname routes to `http://127.0.0.1:3000`; do not tunnel MySQL ports. Store the connection token in the ignored `.secrets/voting-tunnel.token` file with restricted filesystem access, or supply an existing private token file via the script parameter.

Run the tunnel in another terminal:

```powershell
npm run tunnel:start
# Existing authorized local tunnel, for example:
powershell -NoProfile -File .\scripts\start-tunnel.ps1 -CloudflaredPath 'D:\path\to\cloudflared.exe' -TokenFile 'D:\private\voting-tunnel.token'
```

Set the exact production frontend origin in CORS_ORIGIN. Frontend Vercel rewrites `/api/:path*` to the tunnel's API hostname; browsers use the Vercel origin for API requests. Check public API and DB health, then verify a real sign-in from the intended client network.

## Verification

```sh
npm run typecheck
npm run build
npm run test:regression
npm audit --omit=dev
```

The regression tests use isolated fixtures. Legacy `tests/test-*.ts` are manual integration scripts; never run them against a live voting database without inspecting their writes and using a disposable database.

## Secrets and operations

Do not commit actual .env files, database dumps, private keys, Cloudflare tokens, logs, node_modules, dist or downloaded binaries. The example file is the only environment template tracked. Keep DB backup and restore procedures separate from source control, and verify recovery before voting. Keep the host awake and powered, with tunnel/backend uptime monitored. Both public endpoints depend on the same PC; a second hostname is not an independent server backup.

The vote uniqueness and eligibility rules are enforced on the server. Never claim end-to-end or secret-ballot readiness from mock load tests alone; verify election setup, roles, ballot behavior and results on isolated test data before the event.
