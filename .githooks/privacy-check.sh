#!/bin/sh
# Blocks personal data from entering Git or leaving this computer. The repository is public.
#   privacy-check.sh staged          what the next commit would contain
#   privacy-check.sh tree <commit>   every file of one commit
#   privacy-check.sh range <commit>  every commit that is not on the remote yet: files, messages, authors
# Private words (names, serials, app names) are read from .private/privacy-terms.txt, one extended regular
# expression per line. That file is ignored by Git and must never be committed. Output names places, not matches.
cd "$(git rev-parse --show-toplevel)" || exit 1
mode=$1; target=$2; bad=0
fail() { bad=1; echo "PRIVACY: $1" >&2; [ -z "$2" ] || printf '%s\n' "$2" | sort -u | head -20 | sed 's/^/    /' >&2; }

paths_re='\.(png|jpe?g|webp|gif|bmp|heic|tiff?|mp4|webm|mov|mkv|m4a|wav|mp3|pdf|apk|aab|db|db-wal|db-shm|sqlite|keystore|jks|p12|pem|log|har|env)$|(^|/)\.env|logcat|(^|/)\.private/|^docs/stage3/s1/sessions/'
text_re='(^|[^A-Za-z])[A-Za-z]:(\\|\\\\|/)(Users|AI|Dev|Programs|home)|/[a-z]/(Users|AI)/|/(Users|home)/[a-z]|(^|[^0-9.])(192\.168|10\.[0-9]{1,3}|172\.(1[6-9]|2[0-9]|3[01]))\.[0-9]{1,3}\.[0-9]{1,3}|BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20}|AKIA[0-9A-Z]{16}'
mail_re='[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.(com|net|org|io|dev|me|edu|gov|co)([^A-Za-z]|$)'
mail_ok='@users\.noreply\.github\.com|noreply@|@example\.'
ai_re='co-authored-by|claude|anthropic|chatgpt|openai|copilot|gemini|generated (with|by)'   # no AI attribution in messages
me=$(git config user.email)   # the owner's own GitHub identity is allowed as author, not inside files
terms=.private/privacy-terms.txt
if [ ! -s "$terms" ]; then echo "PRIVACY: $terms is missing, so private words cannot be checked" >&2; [ "$mode" = tree ] || exit 1; fi
words=$( { [ -f "$terms" ] && grep -v '^#' "$terms"; for w in "$USERNAME" "$COMPUTERNAME"; do [ ${#w} -gt 3 ] && printf '%s\n' "$w"; done; } | grep . | paste -sd'|' -)
self=':!.githooks/privacy-check.sh'

# $@: git grep arguments that select the content (--cached, or commits)
scan_text() {
  h=$(git grep -lIE -e "$text_re" "$@" -- . "$self"); [ -z "$h" ] || fail 'local path, private address or key' "$h"
  h=$(git grep -nIoE -e "$mail_re" "$@" -- . "$self" ':!*package-lock.json' | grep -vE "$mail_ok" | sed -E 's/^(.*:[0-9]+):.*$/\1/'); [ -z "$h" ] || fail 'email address' "$h"
  [ -z "$words" ] || { h=$(git grep -lIiE -e "$words" "$@" -- . "$self"); [ -z "$h" ] || fail 'private word' "$h"; }
}
scan_paths() { h=$(grep -iE "$paths_re"); [ -z "$h" ] || fail 'file type or folder that must stay out of Git' "$h"; }

case $mode in
  staged)
    git diff --cached --name-only --diff-filter=ACMR > "$(git rev-parse --git-dir)/privacy-paths"; scan_paths < "$(git rev-parse --git-dir)/privacy-paths"
    scan_text --cached ;;
  message)
    grep -v '^#' "$target" | grep -qiE "$ai_re" && fail 'AI attribution in the commit message' ''
    grep -v '^#' "$target" | grep -qiE "$text_re|$words" && fail 'commit message' ''
    grep -v '^#' "$target" | grep -E "$mail_re" | grep -qvE "$mail_ok" && fail 'email address in the commit message' '' ;;
  tree)
    f=$(git ls-tree -r --name-only "$target") || exit 1; t=$(mktemp); printf '%s\n' "$f" > "$t"; scan_paths < "$t"; rm -f "$t"; scan_text "$target" ;;
  range)
    c=$(git rev-list "$target" --not --remotes) || exit 1; [ -n "$c" ] || exit 0
    t=$(mktemp); git log --format= --name-only --diff-filter=ACMR "$target" --not --remotes | sort -u > "$t"; scan_paths < "$t"; rm -f "$t"
    scan_text $c
    h=$(git log --format='%h %ae%n%h %ce' "$target" --not --remotes | grep -vE "$mail_ok" | grep -vF " $me" | cut -d' ' -f1); [ -z "$h" ] || fail 'commit by an identity other than the owner' "$h"
    git log --format=%B "$target" --not --remotes | grep -qiE "$ai_re" && fail 'AI attribution in a commit message' ''
    git log --format=%B "$target" --not --remotes | grep -qiE "$text_re|$words" && fail 'commit message' '' ;;
  *) echo "usage: privacy-check.sh staged | message <file> | tree <commit> | range <commit>" >&2; exit 2 ;;
esac
[ $bad = 0 ] || { echo "PRIVACY: stopped. Nothing was committed or pushed. Never bypass this check." >&2; exit 1; }
