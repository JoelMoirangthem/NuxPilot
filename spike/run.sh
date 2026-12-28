#!/bin/bash
# KDE Wayland spike: circle a button in KCalc. Usage: ./run.sh [button name] [screenshot.png]
cd "$(dirname "$0")"
a11y() { busctl --user "$1"-property org.a11y.Bus /org/a11y/bus org.a11y.Status IsEnabled "${@:2}"; }
was=$(a11y get | awk '{print $2}')
kc=; js=$(mktemp)
trap '[ -n "$kc" ] && kill $kc; a11y set b $was; rm -f $js' EXIT
a11y set b true; sleep 1
kcalc >/dev/null 2>&1 & kc=$!
sleep 5
btn=$(timeout 30 python3 find.py kcalc "${1:-Seven}") || exit 1
echo "for (const w of workspace.windowList()) if (w.pid === $kc) { workspace.activeWindow = w; print('NUSGEO $kc', JSON.stringify(w.clientGeometry)); }" > $js
kwin() { qdbus6 org.kde.KWin /Scripting org.kde.kwin.Scripting."$@" >/dev/null; }
kwin loadScript $js nusgeo$kc; kwin start; sleep 2; kwin unloadScript nusgeo$kc
geo=$(journalctl --user --since "-20s" -o cat | grep "NUSGEO $kc " | tail -1); geo=${geo#*NUSGEO $kc }
read -r rect win < <(python3 -c '
import sys,json
b,c=map(json.loads,sys.argv[1:])
j=lambda *v: ",".join(str(round(i)) for i in v)
print(j(c["x"]+b["x"],c["y"]+b["y"],b["width"],b["height"]), j(c["x"],c["y"],c["width"],c["height"]))' "$btn" "$geo") || exit 1
echo "button on screen: $rect"
./node_modules/.bin/electron . --ozone-platform=x11 ${rect//,/ } & el=$!
if [ -n "$2" ]; then
  sleep 4; full=$(mktemp --suffix=.png); spectacle -b -n -f -o $full
  python3 -c '
import sys,gi
gi.require_version("GdkPixbuf","2.0")
from gi.repository import GdkPixbuf
x,y,w,h=map(int,sys.argv[2].split(","))
GdkPixbuf.Pixbuf.new_from_file(sys.argv[1]).new_subpixbuf(x,y,w,h).savev(sys.argv[3],"png",[],[])' $full $win "$2"
  rm -f $full
fi
wait $el
