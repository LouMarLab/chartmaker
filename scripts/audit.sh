#!/usr/bin/env bash
# Dependency audit (SPEC §13.8): npm advisories for the shipped (production) JS dependencies, the whole JS workspace
# for information, and NuGet advisories for the backend (direct + transitive). Prints a summary; exits 1 when a
# HIGH or CRITICAL advisory affects a production dependency or the backend, or when an audit could not run
# (set AUDIT_ALLOW_OFFLINE=1 to only warn when the advisory databases are unreachable).
set -uo pipefail
cd "$(dirname "$0")/.."

status=0
summary=()

js_audit() { # $1 = label, rest = pnpm audit args
  local label="$1"; shift
  local json
  if ! json=$(pnpm audit --json "$@" 2>/dev/null) || [ -z "$json" ]; then
    # pnpm audit exits 1 when it finds anything; only an empty / non-JSON answer means it could not run.
    if [ -z "${json:-}" ] || ! echo "$json" | node -e 'JSON.parse(require("fs").readFileSync(0,"utf8"))' >/dev/null 2>&1; then
      summary+=("$label: COULD NOT RUN (registry unreachable?)")
      [ "${AUDIT_ALLOW_OFFLINE:-0}" = "1" ] || status=1
      return
    fi
  fi
  local line
  line=$(echo "$json" | node -e '
    const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const v = d.metadata?.vulnerabilities ?? {};
    const list = Object.values(d.advisories ?? {}).map((a) => `${a.module_name} ${a.vulnerable_versions} (${a.severity}, ${a.github_advisory_id ?? a.url})`);
    console.log(`critical ${v.critical ?? 0}, high ${v.high ?? 0}, moderate ${v.moderate ?? 0}, low ${v.low ?? 0}` + (list.length ? ` – ${list.join("; ")}` : ""));
    process.exit((v.critical ?? 0) + (v.high ?? 0) > 0 ? 3 : 0);
  ')
  local rc=$?
  summary+=("$label: $line")
  if [ $rc -eq 3 ] && [ "$label" = "pnpm audit --prod" ]; then status=1; fi
}

echo "── pnpm audit --prod (shipped dependencies) ──"
js_audit "pnpm audit --prod"
echo "── pnpm audit (all, incl. dev tooling; informational) ──"
js_audit "pnpm audit (all)"

echo "── dotnet list package --vulnerable --include-transitive (server) ──"
if command -v dotnet >/dev/null 2>&1; then
  export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
  if out=$(cd server && dotnet list package --vulnerable --include-transitive 2>&1); then
    echo "$out"
    if echo "$out" | grep -Eq '\b(High|Critical)\b'; then
      summary+=("dotnet (server): HIGH/CRITICAL advisories – see above"); status=1
    elif echo "$out" | grep -q 'has the following vulnerable packages'; then
      summary+=("dotnet (server): low/moderate advisories – see above")
    else
      summary+=("dotnet (server): no vulnerable packages")
    fi
  else
    echo "$out"
    summary+=("dotnet (server): COULD NOT RUN"); [ "${AUDIT_ALLOW_OFFLINE:-0}" = "1" ] || status=1
  fi
else
  summary+=("dotnet (server): SKIPPED (dotnet not installed)")
fi

echo
echo "── Dependency audit summary ──"
for s in "${summary[@]}"; do echo "  $s"; done
[ $status -eq 0 ] && echo "audit: OK (no high/critical advisories in shipped dependencies)" || echo "audit: FAILED"
exit $status
