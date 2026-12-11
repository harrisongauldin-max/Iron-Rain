#!/usr/bin/env bash
# GD1: the Godot globe's screenshots, headless (a virtual X display and Mesa's software OpenGL, so the Compatibility
# renderer: no GPU needed). On a real GPU, open godot/ in the editor and press F5, or run the Windows build from CI.
#   bash godot/tools/shots.sh [out_dir]       (needs Xvfb; GODOT=path/to/godot if it is not on PATH)
set -u
G=${GODOT:-godot}; OUT=${1:-/tmp/gd1_shots}; cd "$(dirname "$0")/.."
mkdir -p "$OUT"
if [ -z "${DISPLAY:-}" ]; then Xvfb :97 -screen 0 1600x900x24 >/dev/null 2>&1 & XV=$!; export DISPLAY=:97; sleep 2; fi
shot() { local name=$1; shift; timeout 180 "$G" --path . --rendering-method gl_compatibility --rendering-driver opengl3 --audio-driver Dummy --resolution 1600x900 -- --nohud --shot "$OUT/$name.png" "$@" 2>&1 | grep -E "^saved|ERROR"; }
# the views (dist, lat, lon), matching tests/planetmap.html's __pm.setView(dist, lat, lon)
shot default   --view 2.6,10,0
shot whole     --view 4.2,8,4
shot helio_sel --view 1.6,-2,-22 --sel 1
shot aces      --view 2.6,10,0 --aces
shot farside   --view 3.0,8,180 --hover 6
if [ -n "${XV:-}" ]; then kill $XV; fi
