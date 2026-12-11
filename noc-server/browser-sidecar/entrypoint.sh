#!/usr/bin/env bash
set -e

mkdir -p /tmp/sessions
: > /tmp/vnc_tokens

websockify --web=/usr/share/novnc --token-plugin TokenFile --token-source /tmp/vnc_tokens 6080 &

exec python3 /opt/browser/launcher.py
