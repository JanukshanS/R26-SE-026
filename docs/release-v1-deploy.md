# Deploying v1.0 (`release/v1.0-launch`)

What this release adds on top of the current server, and the steps to put it
live. General server setup is in [deployment.md](deployment.md).

## What's new for the server

| Part | Change |
|---|---|
| **garage-management** (new service, 3002) | Workshop system, stock and assets, public garage directory, call logging |
| **parts-management** (new service, 3003) | Spare parts shops and the public parts catalogue. Stores part files in the `parts-files` volume |
| **dispatch** | Push notifications to providers (new table), 50 km distance limit, excluded test providers. Also the team's re-dispatch watchdog and priority window changes |
| **geo-intelligence, predictive-maintenance** | Team changes merged since the last release |
| **kaduna-web** | Driver, garage and parts shop areas, admin "Garage calls" tab, new branding |

All of them are in `docker-compose.yml` except the web app, which builds from
`apps/kaduna-web/Dockerfile` (build context: the **repo root**).

## Before you start: write down the rollback point

```bash
cd /srv/kaduna          # or wherever Dokploy checks the repo out
git rev-parse --short HEAD   # note this commit
git branch --show-current    # note this branch
cp .env .env.backup-$(date +%F)
```

In Dokploy, note the commit of the current successful deployment of each app.

## 1. DNS

Add A records pointing at the VPS for **`garage`** and **`parts`** next to the
existing ones (`garage.vps.kaduna.lk`, `parts.vps.kaduna.lk`). They must
resolve before Caddy (or Dokploy's proxy) can issue certificates.

## 2. Server `.env`

**Keep the server's existing `.env`. Only add the new lines** (sent to you
separately, never through git):

```
GARAGE_DATABASE_URL=...?schema=garage
PARTS_DATABASE_URL=...?schema=parts
INTERNAL_API_TOKEN=...
FILES_DRIVER=local
FILES_SECRET=...
DISPATCH_MAX_DISTANCE_KM=50
DISPATCH_EXCLUDED_PROVIDER_IDS=73fcd706-aad9-45a2-8f4b-430188e6ab6e
```

Check `BASE_DOMAIN` matches the live hostnames (for `*.vps.kaduna.lk` it is
`vps.kaduna.lk`). The parts service builds its public file links from it.

`DISPATCH_EXCLUDED_PROVIDER_IDS` is the Google Play review provider account:
it can sign in, but is never sent real jobs.

## 3. Database

Nothing to run by hand. dispatch, garage-management and parts-management run
`prisma migrate deploy` when their containers start. The migrations only add
schemas, tables, columns and enum values, so the previous code keeps working
against the migrated database. Take a Supabase backup first anyway.

## 4. Deploy

Plain compose:

```bash
bash /srv/kaduna/scripts/deploy.sh release/v1.0-launch
```

With Dokploy: point each app at branch `release/v1.0-launch` and deploy one at
a time, dispatch first, then garage, parts, the rest, and the web app last.

`.github/workflows/deploy.yml` only runs on pushes to `main`, so pushing the
release branch does not deploy anything by itself.

### Web app build arguments

Defaults in the Dockerfile already point at `*.vps.kaduna.lk`. Set
`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` as a build argument (optional; without it the
maps use OpenStreetMap). `NEXT_PUBLIC_INSURER_API_URL` has no default in the
Dockerfile; if the insurer pages are used, add it the same way as before.

## 5. Check

```bash
for h in dispatch geo predict claims garage parts; do
  echo -n "$h: "; curl -s -o /dev/null -w "%{http_code}\n" https://$h.vps.kaduna.lk/health
done
curl -s https://garage.vps.kaduna.lk/api/v1/public/garages | head -c 200; echo
curl -s "https://parts.vps.kaduna.lk/api/v1/public/parts?limit=2" | head -c 200; echo
```

Then: sign in on the web, open the garage workspace and the parts shop, and on
`/admin` (an account whose `profiles.role` is `ops`) open **Garage calls**.

The garage directory is empty until a garage registers, turns on online
booking and chooses to be listed.

## Rolling back

```bash
cd /srv/kaduna
git checkout <commit you noted>
cp .env.backup-<date> .env
docker compose up -d --build --remove-orphans
```

In Dokploy, redeploy the earlier deployment of the affected app. Leave the
database as it is: the new tables are simply unused by the old code.

## Not part of the server

- **Mobile app:** built with EAS from the same branch (`apps/mobile`). It calls
  the `*.vps.kaduna.lk` hosts, including `garage` and `parts`, so deploy the
  server first. Push notifications also need the FCM V1 key in EAS
  (already uploaded) and a new app build.
- **Do not run the full dispatch test suite with a production `DATABASE_URL`.**
  `tests/incidents.route.test.ts` and `tests/incident-cancel.route.test.ts`
  create real incidents.
