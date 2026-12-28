#!/bin/sh
cd "$(dirname "$0")"
(sleep 1; open http://localhost:5500 2>/dev/null || xdg-open http://localhost:5500 2>/dev/null) &
python3 -m http.server 5500 || npx --yes serve -l 5500
