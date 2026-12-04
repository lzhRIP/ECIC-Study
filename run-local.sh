#!/usr/bin/env sh
cd "$(dirname "$0")" || exit 1
exec python serve_local.py
