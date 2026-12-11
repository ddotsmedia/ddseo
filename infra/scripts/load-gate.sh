#!/usr/bin/env bash
# Load gate decision (sourced by preflight.sh; unit-tested in load-gate.test.mjs). Pure: no side effects.
# load_decision <load1> <load5> <elapsed_s> -> prints proceed | wait | abort
#   proceed: load5 <= MAX_LOAD5 (5.0) AND load1 <= MAX_LOAD1 (6.0)
#   wait:    over a limit and elapsed < LOAD_WAIT_MAX_S (1800)      abort: over a limit and the wait budget is spent
#   rollback mode (SKIP_LOAD_GUARD set) always proceeds.
load_decision() {
  local l1=$1 l5=$2 el=${3:-0}
  [ -n "${SKIP_LOAD_GUARD:-}" ] && { echo proceed; return; }
  if awk -v a="$l1" -v b="$l5" -v m1="${MAX_LOAD1:-6.0}" -v m5="${MAX_LOAD5:-5.0}" 'BEGIN{exit !(a<=m1 && b<=m5)}'; then echo proceed
  elif [ "$el" -lt "${LOAD_WAIT_MAX_S:-1800}" ]; then echo wait
  else echo abort; fi
}
