#!/bin/bash
TOKEN=$(grep -m2 'oauth_token' /root/.config/gh/hosts.yml | tail -1 | awk '{print $2}')
for i in $(seq 1 30); do
  code=$(curl -s -D .pr-headers.txt -o .pr-response.json -w '%{http_code}' \
    -X POST \
    -H "Authorization: Bearer $TOKEN" \
    -H "Accept: application/vnd.github+json" \
    -H "X-GitHub-Api-Version: 2022-11-28" \
    https://api.github.com/repos/casaforteicf/vendorai-platform-replit/pulls \
    -d @.pr-body.json)
  echo "attempt=$i code=$code"
  if [ "$code" = "201" ]; then head -c 400 .pr-response.json; exit 0; fi
  if [ "$code" = "422" ]; then cat .pr-response.json; exit 1; fi
  reset=$(grep -i '^x-ratelimit-reset:' .pr-headers.txt | tr -d '\r' | awk '{print $2}')
  now=$(date +%s)
  if [ -n "$reset" ] && [ "$reset" -gt "$now" ]; then
    wait=$((reset-now+5)); [ "$wait" -gt 900 ] && wait=900
    echo "rate-limited; sleeping ${wait}s"; sleep "$wait"
  else
    cat .pr-response.json; sleep 60
  fi
done
echo GAVE_UP; exit 1
