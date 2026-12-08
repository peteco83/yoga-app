# Deploying Momkari Yoga on the NAS (Cloudflare Tunnel)

The site runs at home on the NAS and is published through a Cloudflare Tunnel:
no router port forwarding, no public IP, no certificate to renew by hand.

```
            HTTPS                      outbound-only tunnel
Visitors ─────────▶ Cloudflare edge ───────(cloudflared)───────┐
                   TLS · cache · WAF                          │
                                                              ▼
                                     NAS · docker compose "yoga-app"
                          ┌──────────────────────────────────────────────┐
                          │ cloudflared ─▶ frontend (nginx :80)          │
                          │                     │  /            → Angular│
                          │                     │  /api/*       → API    │
                          │                     ▼                        │
                          │              backend (Go :8080)              │
                          │                     │                        │
                          │                     ▼                        │
                          │              postgres (private network)      │
                          └──────────────────────────────────────────────┘
```

What that buys you:

- **Nothing is exposed.** The NAS makes only outbound connections, so there is
  no open port to scan and the home IP stays hidden.
- **Postgres is unreachable from outside.** It lives on `db-net`, an internal
  network with no internet egress; only the API container joins it.
- **HTTPS, caching and DDoS protection** come from Cloudflare on the free plan.
- **The API is same-origin** (`/api/*` is proxied by nginx), so there is no CORS
  configuration to maintain for the public site.

---

## 0. What you need

| Item | Notes |
| --- | --- |
| A domain | Its nameservers must be on Cloudflare (free plan is enough) |
| NAS with Docker + Compose | UGOS Pro: App Center → Docker. UGOS also ships Portainer on `:9000`; SSH is **off** by default (enable it in the control panel) |
| RAM / disk | ~2 GB free RAM for the first build, ~4 GB disk |

Placeholders used below: `<your-domain.com>` and `<nas-ip>`. This deployment uses
**`momkari.com`**, so read every `<your-domain.com>` as that.

---

## 1. Put the domain on Cloudflare

1. Cloudflare dashboard → **Add a site** → type `<your-domain.com>` → choose the
   **Free** plan.
2. Cloudflare shows two nameservers. At your registrar (where you bought the
   domain) replace the current nameservers with those two.
3. Wait for the zone to show **Active** (minutes to a few hours).

Optional but recommended: register/transfer the domain through **Cloudflare
Registrar** so DNS and billing live in one place (sold at cost, no markup).

### 1a. Buying a new domain at Cloudflare Registrar (no nameserver step)

Buying *at* Cloudflare skips the migration above: a domain registered there is
created directly on Cloudflare's nameservers, so the zone is already **Active**
when the receipt arrives and there is nothing to copy anywhere.

1. Dashboard → **Domain Registration → Register Domains** → search the name →
   pick the number of years → fill in the contact data (ASCII only: no `ü`, no
   `ç`) → pay. A `.com` runs at registry cost (~10–11 USD/year, same at
   renewal); leave **Auto-renew** on.
2. Open the **ICANN registrant verification** email and click the link. Until you
   do, ICANN puts the domain on hold and swaps the nameservers for parking ones;
   verifying restores them automatically.
3. Optional: **DNS → Settings → Enable DNSSEC**.

Two limits worth knowing before you pay: Cloudflare Registrar does not sell
IDN/unicode names, and you cannot point the domain at another DNS provider while
it lives there (that is the whole point). A country TLD such as `.ch` or `.es`
has to be bought at a local registrar — and then you are back to copying
nameservers, i.e. steps 1–3 above and a wait for **Active**.

---

## 2. Create the tunnel

1. Go to **Zero Trust** (`one.dash.cloudflare.com`) → **Networks → Tunnels** →
   **Create a tunnel** → connector type **Cloudflared**.
2. Name it `momkari-nas` and save.
3. On the install screen pick **Docker** and copy the token: the long string
   after `--token`. That is `CLOUDFLARE_TUNNEL_TOKEN`.
4. Still on that screen, add the **public hostnames**:

   | Subdomain | Domain | Path | Service |
   | --- | --- | --- | --- |
   | *(empty)* | `<your-domain.com>` | *(empty)* | `http://frontend:80` |
   | `www` | `<your-domain.com>` | *(empty)* | `http://frontend:80` |

   `frontend` is the Compose service name, resolved inside the tunnel's Docker
   network. Do **not** use `localhost` here: `cloudflared` and `nginx` are
   different containers.

5. **SSL/TLS → Overview**: set the encryption mode to **Full**.
   The origin speaks plain HTTP inside the tunnel, so **Full (strict)** answers
   `526 Invalid SSL certificate`.
6. **SSL/TLS → Edge Certificates**: enable **Always Use HTTPS**, **Automatic
   HTTPS Rewrites**, **Brotli** and **HTTP/3**. Turn on **HSTS** once you have
   confirmed HTTPS works everywhere (it is sticky in browsers).
7. **Speed → Optimization**: enable **Early Hints** (nice for the font CSS).

---

## 3. Put the code on the NAS

Both routes end at the same place: `/volume3/docker/yoga-app` with a filled-in
`.env`. Pick one.

> The volume number belongs to the NAS, it is not a constant: this one keeps its
> Docker folder on **`volume3`** (UGOS, `DXP2800`), so the `/volume3/...` paths
> below are literal. On a NAS that stores Docker on the first volume, read
> `volume1` instead — check with `df -h /` or by looking at the share's path in
> the NAS UI before copying anything. A `docker compose build` run from the
> wrong volume still succeeds; it just builds a folder nothing is serving.

### 3a. From a shell on the NAS (git)

SSH is **off by default** on UGOS. Turn it on in the NAS UI (Control Panel →
Terminal / SSH), then check it from your machine:

```bash
nc -z <nas-ip> 22 && echo "ssh is open"
```

```bash
ssh <user>@<nas-ip>
sudo mkdir -p /volume3/docker
cd /volume3/docker
git clone https://github.com/peteco83/yoga-app.git
cd yoga-app
```

Later updates are just `./scripts/redeploy.sh`.

Your SSH user is usually **not** in the `docker` group on UGOS, so any
`docker`/`docker compose` command answers
`permission denied while trying to connect to the docker API at unix:///var/run/docker.sock`.
Either prefix the commands with `sudo`, or fix it once:

```bash
sudo usermod -aG docker "$USER"   # then close the session and reconnect
docker ps                         # should list containers without sudo
```

The same applies to the cron entry from step 9 (cron jobs run without your
login groups, so use `sudo` there too if you did not join the group).

### 3b. From the Mac, through the mounted share (no SSH)

If the NAS share is mounted (Finder → Connect to Server → `smb://<nas-ip>/docker`)
it appears as `/Volumes/docker`, so this folder *is* the NAS folder:

| On the Mac | On the NAS |
| --- | --- |
| `/Volumes/docker/yoga-app` | `/volume3/docker/yoga-app` |

Push the working tree over and let `rsync --delete` remove files that no longer
belong (old compose files, renamed components):

```bash
cd ~/Projects/yoga-app
rsync -a --delete \
  --include '/.env.example' --exclude '/.env*' --exclude '/.git/' --exclude '/backups/' --exclude '.DS_Store' \
  --exclude '/backend/backend' --exclude '/backend/api' \
  --exclude '/frontend/yoga-frontend/node_modules/' \
  --exclude '/frontend/yoga-frontend/dist/' --exclude '/frontend/yoga-frontend/.angular/' \
  ./ /Volumes/docker/yoga-app/
```

Why those excludes are not cosmetic:

- `/.env` holds the NAS secrets. Copying it from the Mac silently replaces the
  database password of a *running* database with a different one. The pattern is
  `/.env*` (with `.env.example` kept on purpose) because `--delete` also removes
  hand-made copies such as `.env.save`: an excluded path is the only thing rsync
  promises never to touch.
- `dist/`, `.angular/` and `backend/backend` are host build output. The Mac is
  `arm64`, the NAS is `x86_64`: shipping them wastes 30+ MB and can mask a broken
  build (`exec format error` inside the container).

> **Images must be built on the NAS, not on the Mac.** Docker Desktop builds
> `linux/arm64`; the NAS needs `linux/amd64`. Build over SSH/Portainer on the NAS
> and the architecture is correct automatically. Only if you deliberately prebuild
> on the Mac, force the platform (see Appendix A).

> Files written over SMB arrive as `rwxrwxrwx`; that is fine, nothing outside the
> containers reads them.

**If you do not want SSH either:** Portainer already runs on
`http://<nas-ip>:9000`. *Stacks → Add stack → Repository* →
`https://github.com/peteco83/yoga-app`, compose path
`docker-compose.production.yml`, and put the `.env` values in the *Environment
variables* section. Redeploy with *Pull and redeploy*. The NAS then builds from
its own clone, so treat that clone — not the SMB folder — as the source of truth.

### 3c. Fill in `.env`

On the NAS (or through the share, editing `/Volumes/docker/yoga-app/.env`):

```bash
cp .env.example .env
openssl rand -base64 48          # copy the output into JWT_SECRET
nano .env                        # fill in the values below
chmod 600 .env
```

Values to fill in `.env`:

| Variable | What it is |
| --- | --- |
| `POSTGRES_PASSWORD` | Long random password. Letters, digits, `-` and `_` only (it is embedded in a URL) |
| `JWT_SECRET` | The `openssl rand -base64 48` output. Rotating it logs every admin out |
| `CLOUDFLARE_TUNNEL_TOKEN` | Token from step 2 |
| `LAN_BIND` | Leave `127.0.0.1`; set `0.0.0.0` only while testing from your LAN |

Generate a strong password without special characters:

```bash
openssl rand -base64 32 | tr -d '/+=' | cut -c1-32
```

> No SMTP settings are needed: the contact form stores messages in the database
> and you read them on the **Messages** page (`/admin/messages`).

---

## 4. First start

```bash
cd /volume3/docker/yoga-app
docker compose -f docker-compose.production.yml up -d --build
```

> **Already deployed once from this folder?** Compose names the volume after the
> project directory (`yoga-app_db_data`), so an existing volume — including one
> created by the old `docker-compose.nas.yml` — is reused as-is: `init.sql` does
> not run again and the data stays. The `POSTGRES_PASSWORD` in `.env` must then be
> the one the database was created with (keep the value that was already there).

The first build downloads the Node and Go images and compiles the site: expect
3–10 minutes on a NAS. Then:

```bash
docker compose -f docker-compose.production.yml ps
```

All four services must be `running`, and `yoga-api` / `yoga-ui` `healthy`.
`docker compose -f docker-compose.production.yml logs -f cloudflared` should end
with `Registered tunnel connection`.

**Which ports are open, and from where**

| Port | Service | Reachable from |
| --- | --- | --- |
| `5007` (`LAN_PORT`) | nginx — the whole site | **only the NAS itself**, because `LAN_BIND=127.0.0.1`: `curl http://127.0.0.1:5007/` on the NAS |
| `80` | nginx, inside its container | the other containers, i.e. `cloudflared` |
| `8080` | Go API | `web-net` only — never published |
| `5432` | PostgreSQL | `db-net` (internal) only — never published |
| `7844` | Cloudflare Tunnel | **outbound only**: `cloudflared` dials out, nothing listens |

So the public site uses **no port at all**, and no router port forwarding is
needed. `5007` is a convenience for the NAS itself; to open it from another
machine either forward it over SSH —

```bash
ssh -L 5007:127.0.0.1:5007 <user>@<nas-ip>    # then http://localhost:5007 on your Mac
```

— or set `LAN_BIND=0.0.0.0` and `docker compose ... up -d frontend` (then
`http://<nas-ip>:5007` works from any device on the LAN, including the admin
login, which is why it is off by default).

To change the port, set `LAN_PORT=8080` in `.env` and recreate that one service
(`up -d frontend`); it has no effect on the public URL. To see the effective
mapping:

```bash
docker compose -f docker-compose.production.yml port frontend 80
```

---

## 5. Verify

```bash
# nginx, straight from the NAS (no public port involved)
curl -fsS http://127.0.0.1:5007/healthz          # ok

# the whole chain, through Cloudflare
curl -fsS https://<your-domain.com>/healthz      # ok
curl -fsS https://<your-domain.com>/api/health   # {"status":"ok"}
```

For the full sweep there is `scripts/verify-public.sh`: it checks the shell, both
health probes, the illustrations (new one 200 with the right size, the old name
404), that the bundle really carries the current frontend, the `http` → `https`
redirect, HSTS and `www`. One line per check, non-zero exit if anything failed,
so it is safe in a cron job or an uptime monitor:

```bash
./scripts/verify-public.sh                          # https://momkari.com
./scripts/verify-public.sh http://<nas-ip>:5007      # the LAN, no TLS checks
```

Run it right after a deploy and again after purging the Cloudflare cache: if the
bundle line says *parallax/crop antiguos*, the image is still the previous build.

Then, in a private browser window: load the site, switch language, send the
contact form, log in to the admin area.

---

## 6. Change the seeded admin password — before announcing the site

`database/init.sql` creates `admin` / `admin123`. That must not survive contact
with the internet.

```bash
./scripts/set-admin-password.sh            # changes "admin"
./scripts/set-admin-password.sh <username> # changes another account
./scripts/set-admin-password.sh --create   # creates "admin" if it is missing
```

**If it answers `no admin named 'admin'`,** the `admins` table is empty: `init.sql`
only runs against an empty volume, so a database created by an older compose file
never got the seeded row. No password can work in that state, and `/api/login`
answers the same `401 Invalid credentials` for an unknown user as for a wrong
password, so the two are indistinguishable from outside. Create the row:

```bash
sudo ./scripts/set-admin-password.sh --create
```

`--create` runs an upsert (`INSERT … ON CONFLICT (username) DO UPDATE`), so it is
equally safe on a database that does have the row.

You choose the password there — nothing is hardcoded. It is read twice with
hidden input, must be at least 12 characters, and any character is fine
(`&`, `!`, `$`, spaces, accents…) up to **72 bytes**, the bcrypt limit. To
generate one:

```bash
openssl rand -base64 24
```

The script hashes with PostgreSQL's `pgcrypto`, which produces the same bcrypt
format the Go API verifies. Then log in at `https://<your-domain.com>/login` to
confirm.

It touches only the account you name: a second admin needs its own run
(`./scripts/set-admin-password.sh --create other`) or a raw `INSERT INTO admins
(username, password_hash) VALUES ('other', crypt('<password>', gen_salt('bf', 10)))`.
It does **not** kill open sessions — a token lives 24 h, and
`./scripts/rotate-secrets.sh jwt` is what ends them (see §9).

**No shell on the NAS?** With SSH off and only the UGOS Docker app at hand, open
the *Terminal* of the `postgres` container and paste this, replacing the password
(the `$$…$$` quoting keeps any character safe):

```bash
psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c 'CREATE EXTENSION IF NOT EXISTS pgcrypto; INSERT INTO admins (username, password_hash) VALUES ($$admin$$, crypt($$Tu-Clave-Segura-123$$, gen_salt($$bf$$, 10))) ON CONFLICT (username) DO UPDATE SET password_hash = EXCLUDED.password_hash;'
```

Same upsert the script runs, so it can be pasted twice without harm — but do
replace `Tu-Clave-Segura-123` before running it.


---

## 7. Put the admin area behind Cloudflare Access (recommended, free)

The admin pages are public URLs protected only by the login form. Cloudflare
Access adds a second gate at the edge — the page never reaches the NAS unless
the visitor proved who they are.

**Zero Trust → Access → Applications → Add an application → Self-hosted**, then
create one application per path:

| Application name | Domain | Path |
| --- | --- | --- |
| Momkari · login | `<your-domain.com>` | `login` |
| Momkari · members | `<your-domain.com>` | `admin` |
| Momkari · messages | `<your-domain.com>` | `admin/messages` |

Policy for each: **Action: Allow**, **Include → Emails →** your email.
Session duration 24h. Save.

Login options: *One-time PIN* works with no extra account (a code arrives by
email); Google/GitHub are also available.

Notes:

- Access covers the SPA routes only. `/api/*` stays open so the Angular app can
  call it with the JWT it already holds — the API is protected by that token and
  by the login rate limit below.
- Keep an Access session open (or use the *Bypass* policy for your own email) if
  you are testing the admin area from an automated script.

---

## 8. Rate-limit the login form (free plan includes one rule)

**Security → WAF → Rate limiting rules → Create rule**

- Rule name: `login brute force`
- If incoming requests match: **URI Path** `contains` `/api/login` **and**
  **Method** `equals` `POST`
- Rate: `10` requests per `1 minute`, counting by **IP**
- Action: **Block**, duration `10 minutes`

The stack also throttles the same endpoint at the origin
(`frontend/yoga-frontend/nginx.conf`): `limit_req_zone … rate=10r/m` keyed on the
visitor address, `burst=5`, answering `429`. It is not a copy of the rule above —
the WAF only sees traffic that reaches Cloudflare, while the nginx limiter also
covers a client on the LAN and keeps working if the free rule was never created
or gets removed. To confirm it from the outside:

```bash
for i in $(seq 1 10); do
  curl -s -o /dev/null -w '%{http_code} ' -X POST https://<your-domain.com>/api/login \
    -H 'Content-Type: application/json' -d '{"username":"admin","password":"x"}'
done; echo
```

The first five or six answer `401`; the rest answer `429`.

Optional extras: **Bots → Bot Fight Mode** on, **Security Level: Medium**.

---

## 9. Day-two operations

**Deploy an update**

```bash
cd /volume3/docker/yoga-app
./scripts/redeploy.sh          # git pull + rebuild + restart + prune
```

A folder pushed over SMB has no `.git`, so `redeploy.sh` just builds what is
already there. For a change that only touches the frontend, skip the full stack
(postgres, the API and the tunnel are left alone, downtime is one nginx restart):

```bash
cd /volume3/docker/yoga-app
sudo docker compose -f docker-compose.production.yml build frontend
sudo docker compose -f docker-compose.production.yml up -d frontend
curl -s http://127.0.0.1:5007 | grep -o 'main-[A-Z0-9]*\.js'   # a fresh hash
```

Only the containers whose files changed are rebuilt; downtime is a few seconds.
If the update changed images or translations, also purge the cache:
**Cloudflare → Caching → Configuration → Purge Everything**.

**Logs**

```bash
docker compose -f docker-compose.production.yml logs -f --tail=100 backend
docker compose -f docker-compose.production.yml logs -f --tail=100 cloudflared frontend
```

**Backups** (the volume itself is on the NAS, but dumps are portable)

```bash
./scripts/backup-db.sh            # backups/<db>-<timestamp>.sql.gz, keeps 14 days
```

Nightly cron on the NAS (`crontab -e`):

```cron
30 3 * * * cd /volume3/docker/yoga-app && ./scripts/backup-db.sh >> backups/backup.log 2>&1
```

Copy `backups/` somewhere off the NAS regularly (another disk, Backblaze B2,
rclone to a cloud drive). A backup that lives only on the NAS is not a backup.

**Restore**

```bash
gunzip -c backups/yoga_app-20261108-033000.sql.gz \
  | docker compose -f docker-compose.production.yml exec -T postgres \
      psql -U yoga_admin -d yoga_app
```

**Rotate the secrets** (leak, lost laptop, or once a year)

```bash
./scripts/rotate-secrets.sh             # asks: both / JWT only / database only
./scripts/rotate-secrets.sh both --yes  # unattended
```

It generates new values with `openssl`, backs `.env` up to `.env.bak-<timestamp>`,
rewrites only the affected lines (a stale `#JWT_SECRET=` comment is removed, the
rest of the file — including the tunnel token — is kept byte for byte), runs
`ALTER USER` for the database password, recreates **only** the API container, and
then requires `/api/health` to answer `200` within 30 s. If it does not, `.env`
and the database password are put back and the old API is started again: a failed
rotation leaves the site exactly as it was.

| Secret | New value | What the visitor notices |
| --- | --- | --- |
| `JWT_SECRET` | 64 base64 characters | every admin token is void, you log in again at `/login` |
| `POSTGRES_PASSWORD` | 48 hex characters | nothing: `DATABASE_URL` is composed from it, and the admin login lives in the database |

The database password is generated as hex on purpose — `/`, `#` and `%` break the
connection URL, `$` is expanded by Compose and `&` broke `source .env` in the
scripts. Read it later with `grep '^POSTGRES_PASSWORD=' .env`. The last
`KEEP_BACKUPS` backups (3) are kept; `KEEP_BACKUPS=10 ./scripts/rotate-secrets.sh`
keeps more.

**Disk**

```bash
docker system df                  # images, volumes, build cache
docker image prune -f             # stray layers after rebuilds
```

**Uptime check** (optional): point a free monitor (UptimeRobot, BetterStack) at
`https://<your-domain.com>/healthz`. It is served by nginx without touching the
API, so it stays green when only the backend is down; use `/api/health` when you
want to include the database in the check.


---

## 10. Security checklist

- [ ] `.env` is `chmod 600`, contains a 32+ character DB password and a fresh
      `JWT_SECRET`; nothing secret is committed to git.
- [ ] No port forwarding on the router; `LAN_BIND` stays `127.0.0.1`.
- [ ] Cloudflare SSL/TLS mode is **Full**, *Always Use HTTPS* and *HSTS* on.
- [ ] Seeded `admin` / `admin123` password replaced (step 6).
- [ ] Cloudflare Access in front of `login`, `admin`, `admin/messages`.
- [ ] Rate limiting rule on `POST /api/login` at the edge (§8) **and** the nginx
      limiter shipped in `frontend/yoga-frontend/nginx.conf` (10 attempts/minute
      per visitor, `429` after a burst of 5).
- [ ] Known trade-off: the admin JWT lives in `localStorage`
      (`src/app/services/auth.service.ts`), so an XSS could read it. The strict
      `script-src 'self'` CSP in `security-headers.conf` is what keeps that door
      shut — do not loosen it.
- [ ] Nightly backups running, with a copy off the NAS.
- [ ] 2FA on the Cloudflare account (it also protects your DNS).
- [ ] `docker compose -f docker-compose.production.yml ps` shows no service with
      a public port other than the LAN-only bind.

---

## 11. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `502 Bad Gateway` on the site | API container down or unhealthy | `docker compose ... logs --tail=100 backend` |
| `cloudflared` restarts in a loop | Token wrong/expired, or outbound UDP/TCP 7844 blocked | `logs` say `Provided Tunnel token is not valid.` while `.env` still holds the placeholder — paste the token from step 2 and `docker compose ... up -d` |
| `cloudflared` logs `failed to dial` / timeouts | The NAS firewall blocks outbound 7844 | Allow outbound TCP+UDP 7844 (egress only, no port forwarding) |
| Error `1033` from Cloudflare | The tunnel has no healthy connector | `docker compose ... logs cloudflared` |
| Error `526` | SSL/TLS mode is *Full (strict)* but the origin is HTTP | Set **Full** |
| `ERR_TOO_MANY_REDIRECTS` | Mode *Flexible* combined with *Always Use HTTPS* | Set **Full** |
| Login always answers *Invalid credentials* | The seeded hash was replaced by hand, **or** the `admins` row does not exist at all (`init.sql` only runs on an empty volume) | `./scripts/set-admin-password.sh`; if it reports no such user, `./scripts/set-admin-password.sh --create` |
| Login form answers `429` | Working as intended: the nginx limiter (§8) allows a burst of 5 then 10/minute per visitor, and the WAF rule blocks the IP for 10 minutes | Wait a minute; if it persists, check for a password manager retrying in a loop |
| Login shows *Unable to log in. Please try again.* and DevTools show `403 Forbidden` (empty body) on `POST /api/login` | Browsers send `Origin` even to the API of the same origin, and the CORS middleware refuses any origin it does not know. Images built before the `ignoreSameOriginHeader` fix (`backend/main.go`) reject every browser login; `curl` works because it sends no `Origin` | Rebuild the API (`docker compose ... up -d --build backend`), or add the origin: `ALLOWED_ORIGINS=http://<nas-ip>:5007` in `.env` + `up -d --no-deps backend` |
| `password authentication failed for user` in the API logs | `POSTGRES_PASSWORD` was changed after the volume was created — Postgres only reads it on first init | `./scripts/rotate-secrets.sh db` runs the `ALTER USER` for you; recreating the volume (`... down -v`) also works but loses the data |
| Old page after a deploy | Browser or Cloudflare cache | Purge Cloudflare cache; hard reload (`index.html` is `no-cache`) |
| `relation "admins" does not exist` | `init.sql` only runs on an empty volume | `docker compose ... down` then remove the `db_data` volume, or apply `database/init.sql` by hand |
| Backend restart loop with `JWT_SECRET must be configured` | `.env` missing or not loaded | Run compose from the folder that holds `.env` |
| Container exits with `exec format error` | The image was built on a Mac (`arm64`) instead of the NAS (`amd64`) | Rebuild on the NAS, or `docker build --platform linux/amd64` (Appendix A) |
| `cp: .env` overwrote the password and the API cannot log in | The Mac copy was synced over the NAS `.env` | Restore `.env` from the backup, or `ALTER USER` (row above); the rsync in 3b excludes `/.env*` for this reason |
| `permission denied while trying to connect to the docker API at unix:///var/run/docker.sock` | Your SSH/cron user is not in the `docker` group | `sudo <command>`, or `sudo usermod -aG docker "$USER"` and log in again (step 3a) |
| Contact form works but you get no email | By design: messages are stored only | Read them on the **Messages** page (`/admin/messages`) |

Useful one-liners:

```bash
docker compose -f docker-compose.production.yml ps
docker compose -f docker-compose.production.yml logs --tail=200 backend cloudflared
docker exec yoga-ui wget -qO- http://127.0.0.1/healthz
docker exec yoga-api wget -qO- http://127.0.0.1:8080/health
```

---

## 12. Why this shape, and not something else

| Option | Verdict |
| --- | --- |
| **Cloudflare Tunnel + NAS** | ✅ Chosen. Free, HTTPS, cache, WAF, no open ports, data stays home |
| Cloudflare Pages / Netlify / Vercel | Only for the static frontend. The Go API and Postgres would still need a host, and then you get CORS and two deploy pipelines |
| Port forwarding + Let's Encrypt on the NAS | Works, but exposes the home IP and needs 80/443 open; more attack surface and more to maintain |
| Tailscale Funnel | Fine for private access, no custom-domain HTTPS with caching; less suitable for a public site |
| ngrok free | Random URL, bandwidth limits, not for production |
| A VPS (Hetzner ~€4/mo) | The alternative if the NAS must stay off the internet; you take care of updates, TLS and backups yourself |

Cloudflare free plan covers everything above. Paid add-ons only become relevant
with heavy traffic (advanced WAF, image resizing, Argo).

---

## Appendix A — build once locally, pull on the NAS (optional)

Building on the NAS costs a few minutes of CPU. If you prefer, build on your
laptop or in CI and push to the GitHub Container Registry, then run the NAS with
`image:` instead of `build:`:

```bash
# on your machine
echo "$GH_TOKEN" | docker login ghcr.io -u <github-user> --password-stdin
# --platform is mandatory: an Apple Silicon laptop builds arm64, the NAS is amd64
docker build --platform linux/amd64 -t ghcr.io/peteco83/yoga-api:latest ./backend
docker build --platform linux/amd64 -t ghcr.io/peteco83/yoga-ui:latest ./frontend/yoga-frontend
docker push ghcr.io/peteco83/yoga-api:latest
docker push ghcr.io/peteco83/yoga-ui:latest
```

Then replace `build: { context: ... }` with
`image: ghcr.io/peteco83/yoga-api:latest` (and the UI equivalent), log the NAS in
with a read-only token, and `docker compose pull && docker compose up -d`.

## Appendix B — LAN-only access, no Cloudflare

To use the site on the home network before a domain exists:

1. `LAN_BIND=0.0.0.0` in `.env`.
2. Comment out the `cloudflared` service.
3. `docker compose -f docker-compose.production.yml up -d`.
4. Browse to `http://<nas-ip>:5007`.

Plain HTTP on the LAN is fine for testing, but never expose that port through
the router.

