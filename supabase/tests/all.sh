#!/usr/bin/env bash
# Every account test against the local stack (../dev/stack.sh up first). The
# browser tests each have a copy of the trip to themselves, so they run together.
cd "$(dirname "$0")"; O=${SHOTS:-/tmp/shots}; bad=0
node access.test.mjs > $O/access.log 2>&1 || bad=1; tail -1 $O/access.log
node album.test.mjs > $O/album.log 2>&1 || bad=1; tail -1 $O/album.log
node seed.mjs || exit 1
rm -rf "$O/live"; mkdir -p "$O/live"; git -C ../.. archive "${LIVE:-origin/main}" | tar -x -C "$O/live"
# One engine at a time: more pages than that at once and a small machine runs
# out of breath, which looks like a failure and is not one.
n=0; for e in ${E:-chromium webkit}; do pids=; for t in ${T:-join planner account losses off}; do COPY=$n ./browser.sh $t.ui.mjs $e > $O/$t-$e.log 2>&1 & pids="$pids $!"; n=$((n+1)); done
for p in $pids; do wait $p || bad=1; done; done
for f in $O/*-chromium.log $O/*-webkit.log; do echo "$(basename $f .log): $(tail -1 $f)"; grep '✗\|Error' $f; done
exit $bad
