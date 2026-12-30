#!/usr/bin/env bash
# The release's files (release.yml): release-files.sh TAG TITLE NOTES FILE...
# No release yet: made with the files. One with none: given them. One with files already (staged before the tag, so their hashes
# could be locked): those are kept; each of this build's is compared with the release's of the same name, by what it holds (a wheel's
# RECORD and WHEEL, a zip's dates, left out), and the job fails if one differs or none is on it; one the release hasn't (the
# extension's zip, when the extension isn't released) is left off.
set -euo pipefail
tag=$1 title=$2 notes=$3; shift 3
have=$(gh release view "$tag" --json assets -q '.assets | length' 2>/dev/null || echo none)
if [[ "$have" == none ]]; then
  gh release create "$tag" "$@" --title "$title" --notes-file "$notes"
  exit 0
fi
if [[ "$have" == 0 ]]; then
  gh release upload "$tag" "$@"
  exit 0
fi
echo "The release has files already; they are kept. Compared with this build's:"
rm -rf kept && mkdir -p kept && gh release download "$tag" -D kept
(cd kept && sha256sum -- *)
sha256sum -- "$@"
differ=0 same=0
for f in "$@"; do
  n=$(basename "$f"); k="kept/$n"
  if [[ ! -f "$k" ]]; then
    echo "$n: not on the release, left off"; continue
  fi
  rm -rf cmp && mkdir -p cmp/a cmp/b
  case "$n" in
    *.whl) unzip -q "$f" -d cmp/a; unzip -q "$k" -d cmp/b; rm -f cmp/*/*.dist-info/RECORD cmp/*/*.dist-info/WHEEL ;;
    *.zip) unzip -q "$f" -d cmp/a; unzip -q "$k" -d cmp/b ;;
    *) cp "$f" cmp/a/; cp "$k" cmp/b/ ;;
  esac
  if diff -r cmp/a cmp/b >/dev/null; then echo "$n: the same files"; same=$((same + 1)); else echo "$n: differs"; diff -rq cmp/a cmp/b | head -20; differ=1; fi
done
rm -rf cmp
[[ $same -gt 0 ]] || { echo "None of this build's files is on the release"; differ=1; }
exit $differ
