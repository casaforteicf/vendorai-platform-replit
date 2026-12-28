#!/bin/bash
# Run as the repository owner, with a reviewed, read-only allowlist.
set -euo pipefail
export GIT_TERMINAL_PROMPT=0 GIT_NO_REPLACE_OBJECTS=1
repo=/home/vendorai/vendorai-api-auth-test
list=/etc/vendorai/rms-sync.allow
[[ $EUID != 0 && $# == 0 && -d $repo/.git && -r $list ]] || exit 64
cd "$repo"
case "$(git remote get-url origin)" in
  https://github.com/casaforteicf/vendorai-platform-replit.git|https://github.com/casaforteicf/vendorai-platform-replit|git@github.com:casaforteicf/vendorai-platform-replit.git) ;;
  *) echo 'Unexpected origin' >&2; exit 65 ;;
esac
while read -r lot branch sha extra; do
  [[ -n $lot && $lot != \#* ]] || continue
  [[ $lot =~ ^[A-Z][A-Z0-9]{1,15}-[0-9]{1,6}$ && $branch =~ ^[a-zA-Z0-9][a-zA-Z0-9_./-]+$ && $sha =~ ^[a-f0-9]{40}$ && -z $extra ]] || exit 64
  ref=refs/heads/$branch
  git check-ref-format "$ref" || exit 64
  dest=refs/vendorai/verified/$lot
  current=$(git rev-parse -q --verify "$dest" || :)
  if [[ -n $current ]]; then
    [[ $current == "$sha" ]] || { echo "$lot immutable reference conflict"; exit 65; }
    git cat-file -e "$sha^{commit}"
    continue
  fi
  # No checkout, tags, tracking branch, FETCH_HEAD, submodules or code execution.
  actual=$(git ls-remote --exit-code --refs origin "$ref")
  [[ $actual == "$sha"$'\t'"$ref" ]] || { echo "$lot branch changed"; exit 65; }
  git -c fetch.fsckObjects=true fetch -q --no-tags --no-write-fetch-head --no-recurse-submodules --refmap= origin "$sha"
  [[ $(git cat-file -t "$sha") == commit ]] || exit 65
  actual=$(git ls-remote --exit-code --refs origin "$ref")
  [[ $actual == "$sha"$'\t'"$ref" ]] || exit 65
  git update-ref "$dest" "$sha" ""
  echo "$lot verified $sha"
done < "$list"
