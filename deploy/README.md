# Deploying Auraplex to Nomad

Every push to `main` runs the Deploy workflow:

1. **Pick the tag.** It reads the tags of the 8 Auraplex images in Harbor, takes the highest
   `vN` and adds 1 (`v9` → `v10`).
2. **Build** the 8 images from that commit.
3. **Push** them to Harbor, all under that one tag.
4. **Deploy** the `huly` Nomad job with that tag and wait until it is healthy.

Steps 1–3 run on GitHub's own Linux machine (`ubuntu-latest`, job "Build and push images"). The
build needs several GB of memory at once, the web app's webpack build most of all, which the Nomad
host can't spare next to production. Step 4 runs on the self-hosted runner on auraplex01 (job
"Deploy to Nomad"), which only needs `deploy/` and the `nomad` CLI.

| File | What it does |
| --- | --- |
| `.github/workflows/deploy.yml` | Runs on push to `main` (or by hand): builds on GitHub, deploys on auraplex01. |
| `deploy/scripts/images.sh` | The 8 images: front, account, server, workspace, fulltext, collaborator, stats, whatsapp. |
| `deploy/scripts/build-images.sh` | Builds them and tags them locally `auraplex.local/huly/<name>:<tag>`. |
| `deploy/scripts/harbor.sh` | Logs in to Harbor, picks the next tag, pushes the images. |
| `deploy/scripts/nomad-deploy.sh` | Runs the Nomad job with that tag and waits until it is healthy. |
| `deploy/nomad/huly.nomad.hcl` | The `huly` job. Edit it here; the next push deploys the change. |

The job has two groups:

* **data**: Postgres, Elasticsearch, Redpanda, Redis, kvs, hulypulse, rekoni. Pinned images, so a
  normal deploy leaves them running.
* **app**: the 8 Auraplex images from Harbor. The new version must pass its health checks; if it
  does not, Nomad goes back to the last healthy version and the workflow fails.

Ports, the Nomad variable `nomad/jobs/huly` and the APISIX routes are the same as before.

## Tags

* One tag for all 8 images, so the services always come from the same commit. Images that did
  not change get the new tag too.
* A tag is never reused. The push stops before uploading anything if a tag is already in Harbor.
* A failed build uses no number. A push that fails halfway leaves that number used, and the next
  run takes the one after it.
* The first run continues after the highest `vN` already in Harbor. `fulltext` and `stats` were at
  `v2`; they move to the shared number.
* The front shows the tag next to the version. CI builds the front with `common/scripts/release.txt`
  empty and the Nomad job sets `RELEASE` to the tag, so `release.txt` is not used by CI.
* Each run's summary (Actions → the run) lists the tag and the commit it was built from.

Pushes go through Cloudflare, which refuses requests over 100 MB, so `harbor.sh` uploads with
[regctl](https://github.com/regclient/regclient) in 50 MB pieces. The workflow downloads a pinned
regctl and checks its SHA-256.

## A dropping connection

auraplex01's connection to GitHub drops every few minutes, and a normal checkout is one long
download that can't resume. That is one more reason the build runs on GitHub's machine. The deploy
job on auraplex01 uses no ready-made GitHub actions, and:

* **checks out only `deploy/`**: the commit and its folder listing, then the few files in
  `deploy/`, each piece retried up to 10 times.
* **downloads Node from nodejs.org with `deploy/scripts/fetch-file.sh`** (the deploy script reads
  Nomad's answers with it), which resumes after every drop and checks the SHA-256. It is kept on
  the server after the first run.

npm downloads are retried 6 times with long timeouts (`common/config/rush/.npmrc`), which also
helps local builds.

## Going back to an older version

Actions → Deploy → Run workflow, and put the tag (for example `v9`) in
**Build nothing and deploy this tag**. It checks that all 8 images have that tag in Harbor, then
deploys it.

## One-time setup

1. **Make the GitHub repository private** (Settings → General → Danger Zone → Change visibility).
   The runner below can reach your Nomad host, and on a public repository anyone's pull request
   could run code on it. Logs of public repositories are public too. On a private repository the
   build job uses your plan's GitHub Actions minutes and a smaller machine; check GitHub's current
   limits for your plan.

2. **Install a runner on auraplex01.** In GitHub: Settings → Actions → Runners → New self-hosted
   runner → Linux (x64), and follow the commands it shows. When `config.sh` asks for labels, add
   `auraplex01`. Then install it as a service: `sudo ./svc.sh install <user> && sudo ./svc.sh start`.

   The runner's user needs the `nomad` CLI, `curl`, `sha256sum` and `git` on its PATH. It builds
   nothing, so it needs no Docker access and little disk or memory.

   Each build runs on a fresh GitHub machine, so it builds every package (no Rush build cache
   carries over between runs).

3. **Harbor robot account.** In Harbor: Projects → huly → Robot Accounts → New Robot Account.
   Name it for example `github-ci`, and give it **Repository: Push and Pull** (Pull also lets it
   read the tags). Copy the secret it shows; Harbor shows it only once. Its full name looks like
   `robot$huly+github-ci`. Don't use the `admin` login for CI.

   Optional, recommended: a second robot account with **Pull** only, for Nomad. Nomad keeps the
   login it pulls with inside the job, where anyone who can read the job can see it.

4. **GitHub secrets** (Settings → Secrets and variables → Actions → Secrets):

   | Secret | Value |
   | --- | --- |
   | `HARBOR_REGISTRY` | `<harbor host>:<port>/huly`. `https://` in front is fine; without `/<project>` it uses `huly`. Not a link to a Harbor page (`.../harbor/projects/...`). |
   | `HARBOR_USERNAME` | the robot account's full name, `robot$huly+github-ci` (the admin login also works) |
   | `HARBOR_PASSWORD` | the robot account's secret (or that login's password) |
   | `HARBOR_PULL_USERNAME`, `HARBOR_PULL_PASSWORD` | optional: the pull-only robot for Nomad. Without them Nomad uses the login above. |
   | `NOMAD_TOKEN` | if your cluster uses ACLs: a token that can submit the `huly` job and read its deployments |
   | `NOMAD_ADDR` | only if Nomad does not answer on `http://127.0.0.1:4646` on auraplex01 (a variable works too) |

5. **First deploy.** This job file splits the old single group in two, so the first rollout
   restarts everything once, databases included (their data stays on the host volumes). Do it at a
   quiet time: push to `main`, or open Actions → Deploy → Run workflow.

## Model changes

Existing workspaces only pick up changes under `models/` when `common/scripts/version.txt` goes up;
the workspace service then upgrades them on its own after the deploy. The workflow warns when
`models/` changed and the version did not. Raise the last number, for example `"0.7.427"` → `"0.7.428"`.

## By hand

On auraplex01, with the tag already in Harbor:

```bash
export HARBOR_REGISTRY='<harbor host>:<port>/huly'
export NOMAD_VAR_harbor_username='robot$huly+github-ci'
read -rs -p 'Harbor robot secret: ' NOMAD_VAR_harbor_password; export NOMAD_VAR_harbor_password; echo
NOMAD_TOKEN=... bash deploy/scripts/nomad-deploy.sh v9
```

To build the images on another machine, run `deploy/scripts/build-images.sh <tag>` there and then
`deploy/scripts/harbor.sh push <tag>` (with `HARBOR_REGISTRY`, the Harbor login and regctl set up as
in the workflow). If a build ever finds no image for a service, run the Deploy workflow by hand
with **Rebuild every image** ticked.
