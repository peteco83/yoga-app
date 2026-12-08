#!/usr/bin/env bash
# Sets the password of an admin account.
#
# Use it right after the first deploy: database/init.sql seeds admin/admin123,
# which must never stay on a public site.
#
#   ./scripts/set-admin-password.sh               # changes "admin"
#   ./scripts/set-admin-password.sh my-user       # changes another account
#   ./scripts/set-admin-password.sh --create      # creates "admin" if missing
#
# --create exists because init.sql only runs against an empty volume: a database
# created by an older compose file has no admins row at all, and a plain UPDATE
# would silently leave the site with no way in.
set -euo pipefail
cd "$(dirname "$0")/.."

COMPOSE_FILE=docker-compose.production.yml
USERNAME=admin
CREATE=0

usage() {
  sed -n '2,13p' "$0" | sed 's/^# \{0,1\}//'
}

while [ $# -gt 0 ]; do
  case "$1" in
  -c | --create) CREATE=1 ;;
  -h | --help)
    usage
    exit 0
    ;;
  -*)
    echo "unknown option: $1 (try --help)" >&2
    exit 1
    ;;
  *) USERNAME=$1 ;;
  esac
  shift
done

if [ ! -f .env ]; then
  echo "missing .env - copy .env.example to .env and fill it in" >&2
  exit 1
fi

# Read .env without `source`: a password containing & ! $ or a space is valid
# for Docker (which parses the file itself) but would break shell sourcing.
env_get() {
  sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" .env | tail -n 1 |
    sed -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'$/\1/" -e 's/[[:space:]]*$//'
}

POSTGRES_USER=$(env_get POSTGRES_USER)
POSTGRES_DB=$(env_get POSTGRES_DB)

# Fail before asking for the password, with a fix, instead of half way through.
if ! docker info >/dev/null 2>&1; then
  cat >&2 <<EOF
cannot talk to the Docker daemon (permission denied on /var/run/docker.sock?)

  run it with sudo:      sudo $0 $USERNAME
  or join the group:     sudo usermod -aG docker "\$USER"   (then log in again)
EOF
  exit 1
fi

if [ -z "$(docker compose -f "$COMPOSE_FILE" ps -q postgres 2>/dev/null)" ]; then
  echo "the postgres container is not running - start the stack first:" >&2
  echo "  docker compose -f $COMPOSE_FILE up -d" >&2
  exit 1
fi

read -r -s -p "New password for '$USERNAME': " PASSWORD
echo
read -r -s -p "Repeat password: " PASSWORD2
echo

if [ "$PASSWORD" != "$PASSWORD2" ]; then
  echo "passwords do not match" >&2
  exit 1
fi

if [ "${#PASSWORD}" -lt 12 ]; then
  echo "use at least 12 characters" >&2
  exit 1
fi

# pgcrypto's gen_salt('bf', 10) emits the same $2a$ bcrypt hashes that the Go
# API verifies, so no extra tooling is needed on the NAS.
run_sql() {
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -v ON_ERROR_STOP=1 -q -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
    -v username="$USERNAME" -v password="$PASSWORD"
}

if [ "$CREATE" = 1 ]; then
  run_sql <<'SQL'
CREATE EXTENSION IF NOT EXISTS pgcrypto;
INSERT INTO admins (username, password_hash)
     VALUES (:'username', crypt(:'password', gen_salt('bf', 10)))
ON CONFLICT (username) DO UPDATE
       SET password_hash = EXCLUDED.password_hash;
SQL
else
  run_sql <<'SQL'
CREATE EXTENSION IF NOT EXISTS pgcrypto;
UPDATE admins
   SET password_hash = crypt(:'password', gen_salt('bf', 10))
 WHERE username = :'username';
SQL
fi

# `psql -c` does not interpolate :'variables', so feed the check on stdin.
updated=$(docker compose -f "$COMPOSE_FILE" exec -T postgres \
  psql -tA -v username="$USERNAME" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f - <<'SQL'
SELECT count(*) FROM admins WHERE username = :'username';
SQL
)

if [ "${updated:-0}" = "0" ]; then
  echo "no admin named '$USERNAME' - existing accounts:" >&2
  docker compose -f "$COMPOSE_FILE" exec -T postgres \
    psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, username FROM admins" >&2
  echo >&2
  echo "create it with: sudo $0 --create $USERNAME" >&2
  exit 1
fi

if [ "$CREATE" = 1 ]; then
  echo "password set for '$USERNAME' (created if it was missing) - log in at /login to confirm"
else
  echo "password updated for '$USERNAME' (log in at /login to confirm)"
fi
