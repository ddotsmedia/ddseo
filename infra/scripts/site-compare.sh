#!/usr/bin/env bash
# Site-list comparison used by remote-deploy.sh (sourced; unit-tested in site-compare.test.mjs). Pure: reads two "host code" files, prints to stdout, no side effects.
# Files hold one "host code" per line (the preflight snapshot / the post-deploy snapshot / the last-known baseline).

# site_changes PRE POST -> one "host before after" line for every site in PRE whose status differs in POST.
# A site that is in PRE but absent from POST prints after="missing" (it counts as changed); a site that fails (any other code than before) differs too.
site_changes() {
  awk 'NR==FNR { post[$1] = $2; next } { a = ($1 in post) ? post[$1] : "missing"; if (a != $2) print $1, $2, a }' "$2" "$1"
}
# site_delta OLD NEW -> "<added> <removed>" counts of hosts that appear only in NEW / only in OLD (informational; a missing OLD file counts as no baseline: prints "0 0").
site_delta() {
  [ -s "$1" ] || { echo "0 0"; return; }
  awk 'NR==FNR { o[$1] = 1; next } { n[$1] = 1; if (!($1 in o)) add++ } END { for (h in o) if (!(h in n)) rem++; print add + 0, rem + 0 }' "$1" "$2"
}
# site_delta_hosts OLD NEW -> "+host" / "-host" lines (private log only, never the public Actions log).
site_delta_hosts() {
  [ -s "$1" ] || return 0
  awk 'NR==FNR { o[$1] = 1; next } { n[$1] = 1; if (!($1 in o)) print "+" $1 } END { for (h in o) if (!(h in n)) print "-" h }' "$1" "$2" | sort
}
