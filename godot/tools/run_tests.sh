#!/usr/bin/env bash
# GD1: everything the Godot trial checks, headless, from the repository root or anywhere:
#   bash godot/tools/run_tests.sh            (GODOT=path/to/godot if it is not on PATH; SEEDS=200 by default)
# 1. imports the project; 2. jsmath.gd against V8 on 60,000 vectors; 3. the parity test (planet_war.gd against
# js/planetwar.js on SEEDS wars, week by week); 4. the forecast's speed in both. A summary goes to $SUMMARY
# (/tmp/gd1_summary.md by default). Exit code: 0 when the math and the parity are exact.
set -u
G=${GODOT:-godot}; SEEDS=${SEEDS:-200}; SUMMARY=${SUMMARY:-/tmp/gd1_summary.md}; T=${TMPDIR:-/tmp}
cd "$(dirname "$0")/../.."
ok=0
echo "## GD1, the Godot trial: $(date -u +%F)" > "$SUMMARY"
timeout 900 "$G" --headless --path godot --import > "$T/gd1_import.log" 2>&1 || echo "import exited $? (see $T/gd1_import.log)"
node godot/tests/jsmath_vectors.mjs --out "$T/gd1_jsmath.txt"
timeout 600 "$G" --headless --path godot -s res://tests/jsmath.gd -- --vectors "$T/gd1_jsmath.txt" > "$T/gd1_jsmath.log" 2>&1 || ok=1
grep -E "^jsmath|differs" "$T/gd1_jsmath.log" | tee -a "$SUMMARY"
node godot/tests/parity_dump.mjs --seeds "$SEEDS" --out "$T/gd1_parity.jsonl"
timeout 3000 "$G" --headless --path godot -s res://tests/parity.gd -- --dump "$T/gd1_parity.jsonl" --report "$T/gd1_parity.txt" > "$T/gd1_parity.log" 2>&1 || ok=1
if [ -s "$T/gd1_parity.txt" ]; then cat "$T/gd1_parity.txt"; { echo '```'; cat "$T/gd1_parity.txt"; echo '```'; } >> "$SUMMARY"; else echo "parity: no report (see $T/gd1_parity.log)" | tee -a "$SUMMARY"; tail -20 "$T/gd1_parity.log"; ok=1; fi
js=$(node godot/bench/forecast_bench.mjs --runs 7)
gd=$(timeout 1200 "$G" --headless --path godot -s res://bench/forecast_bench.gd -- --runs 5 2>/dev/null | grep '"engine"')
echo "$js"; echo "$gd"
python3 - "$js" "$gd" >> "$SUMMARY" <<'PY'
import json, sys
j, g = json.loads(sys.argv[1]), json.loads(sys.argv[2])
print(f"forecast(n = 200), the legate's plan on Mercury in week 1: {j['engine']} {j['ms_median']} ms, {g['engine']} {g['ms_median']} ms: GDScript is {g['ms_median'] / j['ms_median']:.1f}× slower (same result: {j['forecast']} / {g['forecast']})")
PY
tail -1 "$SUMMARY"
exit $ok
