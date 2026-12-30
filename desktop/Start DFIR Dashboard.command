#!/bin/sh
cd "$(dirname "$0")" || exit 1
for py in /Library/Frameworks/Python.framework/Versions/Current/bin/python3 /opt/homebrew/bin/python3 /usr/local/bin/python3 python3; do
  if "$py" -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
    "$py" app.py "$@"; status=$?
    [ $status -eq 0 ] || { printf '\nDFIR Artifact Dashboard stopped with an error. Press Return to close.'; read -r _; }
    exit $status
  fi
done
echo "Python 3.9 or newer was not found. Install it from https://www.python.org/downloads/ and try again."
printf 'Press Return to close.'; read -r _
