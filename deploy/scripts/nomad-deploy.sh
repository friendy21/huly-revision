#!/usr/bin/env bash
# Auraplex: roll out the "huly" Nomad job with the Harbor images tagged <tag>, then wait
# until the deployment is healthy. If the new version fails its health checks, Nomad
# goes back to the last healthy version and this script fails.
#
#   deploy/scripts/nomad-deploy.sh v10
#
# Needs in the environment:
#   HARBOR_REGISTRY             <harbor host>:<port>/<project>
#   NOMAD_VAR_harbor_username   the Harbor login Nomad pulls the images with
#   NOMAD_VAR_harbor_password
#   NOMAD_ADDR                  default http://127.0.0.1:4646
#   NOMAD_TOKEN                 if your cluster uses ACLs
set -euo pipefail
cd "$(dirname "$0")/../.."
source deploy/scripts/images.sh

TAG="${1:?usage: nomad-deploy.sh <tag>}"
REGISTRY="$(harbor_registry)"
: "${NOMAD_VAR_harbor_username:?set NOMAD_VAR_harbor_username (the Harbor login Nomad pulls with)}"
: "${NOMAD_VAR_harbor_password:?set NOMAD_VAR_harbor_password}"
JOB_FILE=deploy/nomad/huly.nomad.hcl
JOB=huly
WAIT_MINUTES=20
export NOMAD_ADDR="${NOMAD_ADDR:-http://127.0.0.1:4646}"
# Without the trailing slash: "<addr>/" + "/v1/..." gives "//v1/...", which Nomad answers with a
# redirect instead of JSON.
while [ "${NOMAD_ADDR%/}" != "$NOMAD_ADDR" ]; do NOMAD_ADDR="${NOMAD_ADDR%/}"; done
vars=(-var "registry=$REGISTRY" -var "image_tag=$TAG")

api () { curl -fsSL -H "X-Nomad-Token: ${NOMAD_TOKEN:-}" "$NOMAD_ADDR/v1/$1"; }
field () { node -e 'let d=JSON.parse(require("fs").readFileSync(0,"utf8")); for (const k of process.argv[1].split(".")) d = d == null ? d : d[k]; console.log(d ?? "")' "$1"; }

nomad job validate "${vars[@]}" "$JOB_FILE"
nomad job plan "${vars[@]}" "$JOB_FILE" || true # exit code 1 only means "there are changes"
nomad job run -detach "${vars[@]}" "$JOB_FILE"

version="$(api "job/$JOB" | field Version)"
echo "Submitted job version $version ($TAG), waiting for its deployment ..."

deadline=$((SECONDS + WAIT_MINUTES * 60))
while :; do
  deployment="$(api "job/$JOB/deployment" || echo null)"
  dep_version="$(echo "$deployment" | field JobVersion)"
  status="$(echo "$deployment" | field Status)"
  description="$(echo "$deployment" | field StatusDescription)"
  if [ "$dep_version" = "$version" ]; then
    case "$status" in
      successful) echo "Deployment healthy: $description"; break ;;
      failed|cancelled) echo "::error title=Deploy failed::$description"; exit 1 ;;
      *) echo "  $status: $description" ;;
    esac
  else
    echo "  waiting for Nomad to start the deployment ..."
  fi
  [ "$SECONDS" -lt "$deadline" ] || { echo "::error title=Deploy timed out::No healthy deployment after $WAIT_MINUTES minutes"; exit 1; }
  sleep 15
done
