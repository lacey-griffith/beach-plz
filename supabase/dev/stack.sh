#!/usr/bin/env bash
# A local copy of what a Supabase project runs, for tests: Postgres, the
# sign-in server and the data API, from the images Supabase publishes.
#   supabase/dev/stack.sh up      start fresh, with every migration applied
#   supabase/dev/stack.sh down
# Nothing here is a secret: these values exist only on this machine.
set -euo pipefail
cd "$(dirname "$0")"
PG=supabase/postgres:17.6.1.178 AUTH=supabase/gotrue:v2.200.0 REST=postgrest/postgrest:v14.1 MAIL=axllent/mailpit:latest
SECRET=local-only-jwt-secret-at-least-32-characters PASS=localpass
down() { docker rm -f bp-db bp-auth bp-rest bp-mail >/dev/null 2>&1 || true; docker network rm bp >/dev/null 2>&1 || true; [ -f /tmp/bp-gateway.pid ] && kill "$(cat /tmp/bp-gateway.pid)" 2>/dev/null || true; rm -f /tmp/bp-gateway.pid; }
sql() { docker exec -i -e PGPASSWORD=$PASS bp-db psql -h 127.0.0.1 -v ON_ERROR_STOP=1 -q -U "${2:-postgres}" -d postgres -f - <<<"$1"; }
if [ "${1:-up}" = down ]; then down; exit 0; fi
down
docker network create bp >/dev/null
docker run -d --name bp-db --network bp -p 127.0.0.1:54322:5432 -e POSTGRES_PASSWORD=$PASS -e JWT_SECRET=$SECRET $PG >/dev/null
for _ in $(seq 60); do docker exec -e PGPASSWORD=$PASS bp-db psql -h 127.0.0.1 -U postgres -d postgres -qtc 'select 1' >/dev/null 2>&1 && sleep 1 && break; sleep 1; done
for r in supabase_auth_admin authenticator; do sql "alter role $r with login password '$PASS'" supabase_admin; done
docker run -d --name bp-mail --network bp -p 127.0.0.1:54324:8025 $MAIL >/dev/null
docker run -d --name bp-auth --network bp -p 127.0.0.1:59999:9999 \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://127.0.0.1:54321/auth/v1 \
  -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$PASS@bp-db:5432/postgres?search_path=auth" \
  -e GOTRUE_SITE_URL=http://127.0.0.1:54321/account.html -e 'GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:54321/**' \
  -e GOTRUE_JWT_SECRET=$SECRET -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_JWT_EXP="${JWT_EXP:-3600}" \
  -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=true -e GOTRUE_PASSWORD_MIN_LENGTH=8 -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 \
  -e GOTRUE_SMTP_HOST=bp-mail -e GOTRUE_SMTP_PORT=1025 -e GOTRUE_SMTP_ADMIN_EMAIL=trips@example.com -e GOTRUE_SMTP_SENDER_NAME='Beach Please' $AUTH >/dev/null
for _ in $(seq 60); do curl -sf http://127.0.0.1:59999/health >/dev/null && break; sleep 1; done
for f in ../migrations/*.sql; do echo "  $(basename "$f")"; docker exec -i -e PGPASSWORD=$PASS bp-db psql -h 127.0.0.1 -v ON_ERROR_STOP=1 -q -1 -U postgres -d postgres -f - < "$f"; done
docker run -d --name bp-rest --network bp -p 127.0.0.1:53000:3000 -e "PGRST_DB_URI=postgres://authenticator:$PASS@bp-db:5432/postgres" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=$SECRET -e PGRST_DB_EXTRA_SEARCH_PATH=public,extensions $REST >/dev/null
ANON_JWT=$(node -e "const c=require('crypto'),b=x=>Buffer.from(JSON.stringify(x)).toString('base64url');const h=b({alg:'HS256',typ:'JWT'})+'.'+b({role:'anon',iss:'local',exp:4102444800});console.log(h+'.'+c.createHmac('sha256','$SECRET').update(h).digest('base64url'))")
ANON_JWT=$ANON_JWT nohup node gateway.mjs >/tmp/bp-gateway.log 2>&1 & echo $! >/tmp/bp-gateway.pid
for _ in $(seq 30); do [ "$(curl -s -o /dev/null -w '%{http_code}' -H 'apikey: sb_publishable_local' http://127.0.0.1:54321/rest/v1/trips)" = 401 ] && break; sleep 1; done
echo "ready on http://127.0.0.1:54321"
