#!/usr/bin/env bash
# Install Chromium for the journeys, with the system packages it needs, on a CI runner.
#
# The browser comes from Playwright's CDN, its system packages (fonts mostly) from Ubuntu's apt
# mirrors, which failed to connect on two heads of one pull request within an hour. A cache of
# ~/.cache/ms-playwright would keep only the browser, and --with-deps would still reach apt on
# every fresh runner, so the whole install is tried again instead: three times, a minute apart.
set -euo pipefail

for try in 1 2 3; do
  if bunx playwright install --with-deps chromium; then
    exit 0
  fi
  if [ "$try" -lt 3 ]; then
    echo "Installing Chromium failed on try $try; trying again in a minute." >&2
    sleep 60
  fi
done
echo "Installing Chromium failed three times." >&2
exit 1
