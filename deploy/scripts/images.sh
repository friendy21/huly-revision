# Auraplex: the images CI builds, pushes to Harbor and runs in the Nomad "app" group.
# Sourced by build-images.sh and harbor.sh. Every image gets the same tag per release.
#
# folder              | rush package                    | image docker:build makes | name in Harbor and the Nomad job
IMAGES=(
  "pods/front          @hcengineering/pod-front          hardcoreeng/front         front"
  "pods/account        @hcengineering/pod-account        hardcoreeng/account       account"
  "pods/server         @hcengineering/pod-server         hardcoreeng/transactor    server"
  "pods/workspace      @hcengineering/pod-workspace      hardcoreeng/workspace     workspace"
  "pods/fulltext       @hcengineering/pod-fulltext       hardcoreeng/fulltext      fulltext"
  "pods/collaborator   @hcengineering/pod-collaborator   hardcoreeng/collaborator  collaborator"
  "pods/stats          @hcengineering/pod-stats          hardcoreeng/stats         stats"
  "services/whatsapp   @hcengineering/pod-whatsapp       hardcoreeng/whatsapp      whatsapp"
)

# The Harbor registry the images go to, from HARBOR_REGISTRY. Accepts <host>:<port>/<project>,
# with or without https:// in front. Without a project, the images go to the "huly" project.
# Error messages never print the value, so the Harbor address stays out of public logs.
harbor_registry () {
  local r="${HARBOR_REGISTRY:-}"
  r="${r#https://}"
  r="${r#http://}"
  r="${r%/}"
  if [ -z "$r" ]; then
    echo "HARBOR_REGISTRY is not set. Use <harbor host>:<port>/<project>." >&2
    return 1
  fi
  case "$r" in
    */*/* | */harbor*)
      echo "HARBOR_REGISTRY looks like a link to a Harbor web page. Use only <harbor host>:<port>/<project>, for example registry.example.com:8443/huly." >&2
      return 1
      ;;
    */*) ;;
    *) r="$r/huly" ;;
  esac
  echo "$r"
}
