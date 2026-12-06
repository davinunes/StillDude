#!/usr/bin/env bash
set -e

export DISPLAY=:99

rm -f /tmp/.X99-lock

Xvfb :99 -screen 0 1920x1080x24 -ac +extension GLX +extension RANDR +render -noreset &
sleep 1

openbox &
sleep 0.5

x11vnc -display :99 -forever -shared -nopw -rfbport 5900 -bg -xkb -xrandr resize
websockify --web=/usr/share/novnc 6080 localhost:5900 &

exec python3 /opt/browser/launcher.py
