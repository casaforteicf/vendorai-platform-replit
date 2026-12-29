#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
git init -q -b main "$t/source"
commit(){ git -C "$t/source" -c user.name=test -c user.email=test@example.invalid commit -qm test --allow-empty; }
commit
git clone -q "$t/source" "$t/local"
git -C "$t/source" switch -qc feat/test
commit
sha=$(git -C "$t/source" rev-parse HEAD)
sed -e "s|^repo=.*|repo=$t/local|" -e "s|^list=.*|list=$t/list|" -e "s@^  https:.*@  $t/source) ;;@" sync.sh >"$t/run"
echo 'untouched' >"$t/local/note"
echo "RMS-1 feat/test $sha" >"$t/list"
bash "$t/run"
bash "$t/run"
cd "$t/local"
[[ $(git rev-parse refs/vendorai/verified/RMS-1) == "$sha" && $(git branch --show-current) == main && $(cat note) == untouched && ! -e .git/FETCH_HEAD ]]
! git show-ref --verify --quiet refs/remotes/origin/feat/test || exit 1
commit
expect_failure(){ if bash "$t/run"; then exit 1; fi; }
echo "RMS-2 feat/test $sha" >"$t/list"
expect_failure
echo "RMS-1 feat/test $(git -C "$t/source" rev-parse HEAD)" >"$t/list"
expect_failure
echo "RMS-2 ../test $sha" >"$t/list"
expect_failure
git remote set-url origin /unexpected
expect_failure
[[ $(git rev-parse refs/vendorai/verified/RMS-1) == "$sha" ]]
echo 'PASS'
