#!/bin/sh
# NetViz network scan for macOS and Linux. Only scan a network you own or may look at.
#   curl -fsSL https://netviz.woofi-developments.at/scan.sh | sh
set -eu
site="${NETVIZ_SITE:-https://netviz.woofi-developments.at}"

# On a Mac without Apple's developer tools "python3" is only a stub that offers to install them.
if [ "$(uname)" = Darwin ] && [ "$(command -v python3)" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then
  echo "Your Mac first needs Apple's command line tools. Accept the window that opens, then run the same line again."
  xcode-select --install
  exit 1
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "Please install Python 3 with your package manager, then run the same line again."
  exit 1
fi

dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
curl -fsSL "$site/netviz-scan.py" -o "$dir/netviz-scan.py"
# The script itself arrives through a pipe, so questions have to be read from the terminal.
if (: </dev/tty) 2>/dev/null; then
  python3 "$dir/netviz-scan.py" "$@" </dev/tty
else
  python3 "$dir/netviz-scan.py" "$@"
fi
