#!/usr/bin/env bash
# Turns accounts on or off in the files (then commit and publish as usual).
#   supabase/switch.sh on | off
set -euo pipefail; cd "$(dirname "$0")/.."
case "${1:-}" in on) v=true;; off) v=false;; *) echo "on or off"; exit 2;; esac
grep -q "url: 'https" assets/accounts-config.js || [ $v = false ] || { echo "Put the project's address and key in assets/accounts-config.js first."; exit 1; }
sed -i.bak -E "s/on: (true|false)/on: $v/" assets/accounts-config.js
for f in index lists home profile join; do sed -i.bak -E "s#var on = (true|false); // supabase/switch.sh#var on = $v; // supabase/switch.sh#" $f.html; done
rm -f assets/accounts-config.js.bak index.html.bak lists.html.bak home.html.bak profile.html.bak join.html.bak
echo "accounts are $1 in $(grep -l "var on = $v; // supabase/switch.sh" *.html | wc -l) pages; $(grep -o "on: [a-z]*" assets/accounts-config.js)"
