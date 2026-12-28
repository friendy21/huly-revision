# Flow Workspace

Flow Workspace is an all-in-one workspace for teams. It brings chat, projects and tasks, CRM, recruiting, HR, documents, calendar and planning together in one app, along with WhatsApp, Telegram and Gmail conversations.

Flow Workspace is based on the open-source [Huly Platform](https://github.com/hcengineering/platform) by Hardcore Engineering, licensed under the Eclipse Public License 2.0.

## About

This repository contains all of Flow Workspace: the web app, the desktop app, the server and the services around it. The applications inside the workspace include Chat, Project Management, CRM, HRM, ATS, Documents, Drive, Calendar, Planner and Office (video meetings), with integrations for WhatsApp, Telegram and Gmail.

## Table of Contents

- [Flow Workspace](#flow-workspace)
  - [About](#about)
  - [Table of Contents](#table-of-contents)
  - [Self-Hosting](#self-hosting)
  - [Deployment](#deployment)
  - [API Client](#api-client)
  - [Changelog](#changelog)
  - [Versions](#versions)
  - [Architecture](#architecture)
  - [Project structure](#project-structure)
  - [Pre-requisites](#pre-requisites)
  - [Verification](#verification)
  - [Branches \& Contributing](#branches--contributing)
  - [Setup dev environment](#setup-dev-environment)
  - [Fast start](#fast-start)
  - [Installation](#installation)
  - [Build and run](#build-and-run)
  - [Run in development mode](#run-in-development-mode)
  - [Update project structure and database](#update-project-structure-and-database)
  - [Troubleshooting](#troubleshooting)
  - [Build \& Watch](#build--watch)
  - [Tests](#tests)
    - [Unit tests](#unit-tests)
    - [UI tests](#ui-tests)
  - [Package publishing](#package-publishing)
  - [Native Windows build](#native-windows-build)
  - [WSL build guide](#wsl-build-guide)

## Self-Hosting

Flow Workspace is built and run from this repository with Docker. See [Build and run](#build-and-run) to run it on your own machine and [Deployment](#deployment) for how the production instance is deployed.

## Deployment

Every push to `main` deploys to production. The [Deploy workflow](.github/workflows/deploy.yml) builds the images, pushes them to Harbor under the next `vN` tag (`v9`, `v10`, ...) and rolls out the Nomad job with that tag.

Setup, going back to an older version and deploying by hand are described in [deploy/README.md](deploy/README.md).

## API Client

To work with Flow Workspace programmatically, use the [API Client](https://github.com/hcengineering/huly.core/tree/main/packages/api-client) from the upstream project. It provides a typed interface for the platform's operations and can be used to build integrations and custom applications.

Usage examples are in the upstream [huly-examples](https://github.com/hcengineering/huly-examples) repository.

## Changelog

[changelog.md](./changelog.md) holds the release history of the upstream Huly Platform that Flow Workspace is based on.

## Versions

- **Releases** - each build from `main` gets the next image tag (`v9`, `v10`, ...), shared by all of its images (see [Deployment](#deployment)).
- **Model version** - `common/scripts/version.txt` (for example `0.7.428`) continues the upstream numbering. Raise its last number whenever something under `models/` changes, so existing workspaces are upgraded after the deploy (see [Model changes](deploy/README.md#model-changes)).

## Architecture

For detailed information about the platform architecture, services, and their interactions, see the [Architecture Overview](./ARCHITECTURE_OVERVIEW.md).

## Project structure

| Folder | Contents |
| --- | --- |
| `plugins/` | Client plugins: the UI and resources of each application |
| `models/` | Data models of the plugins |
| `packages/` | Shared UI and client libraries |
| `foundations/` | Core libraries: core, server, networking, accounts, storage |
| `server/`, `server-plugins/` | Server code and server-side triggers |
| `services/` | Standalone services and integrations (WhatsApp, Telegram, Gmail, calendar, AI bot, ...) |
| `pods/` | Docker images of the server services |
| `desktop/`, `desktop-package/` | Desktop app (Electron) |
| `dev/` | Local Docker Compose environment, the web app (`dev/prod`) and developer tools |
| `deploy/` | Production deployment: Nomad job and scripts |
| `tests/`, `qms-tests/`, `ws-tests/` | UI and integration tests |
| `common/`, `scripts/`, `templates/` | Rush configuration, build scripts and project templates |
| `docs/` | Guides, notes and the upstream changelogs |

## Pre-requisites

- Before proceeding, ensure that your system meets the following requirements:
  - [Node.js](https://nodejs.org/en/download/) (version 20 to 24; `.nvmrc` selects 22)
  - [Docker](https://docs.docker.com/get-docker/)
  - [Docker Compose](https://docs.docker.com/compose/install/)

If you use `nvm`, run this after entering the repo to align your shell with the repository Node version:

```bash
nvm use
```

## Verification

To verify the installation, perform the following checks in your terminal:

- Ensure that the `docker` commands are available:

```bash
docker --version
docker compose version
```

## Branches & Contributing

- `main` is the production branch. Every push to it builds and deploys a new version (see [Deployment](#deployment)).
- Work on a separate branch and merge it into `main` when the change is ready to go live.

## Setup dev environment

### To initialise the communication submodule

```bash
git submodule init
git submodule update
```

### To update the communication submodule

```bash
git submodule update
```

### Authentication

This project uses GitHub Packages for dependency management. To successfully download dependencies, you need to generate a GitHub personal access token and log in to npm using that token.

Follow these steps:

1. Generate a GitHub Token:
- Log in to your GitHub account
- Go to **Settings** > **Developer settings** > **Personal access tokens** (https://github.com/settings/personal-access-tokens)
- Click **Generate new token**
- Select the required scopes (at least `read:packages`)
- Generate the token and copy it

2. Authenticate with npm:
```bash
npm login --registry=https://npm.pkg.github.com
```

When prompted, enter your GitHub username, use the generated token as your password


## Fast start

```bash
sh ./scripts/fast-start.sh
```

## Installation

You need Microsoft's [rush](https://rushjs.io) to install the application.

1. Install Rush globally using the command:

```bash
npm install -g @microsoft/rush
```

2. Navigate to the repository root and run the following commands:

```bash
rush install
rush build
```

Alternatively, you can just execute:

```bash
sh ./scripts/presetup-rush.sh
```

## Build and run

Development environment setup requires Docker to be installed on system.

Support is available for both amd64 and arm64 containers on Linux and macOS.

```bash
cd ./dev/
rush build    # Will build all the required packages.
# rush rebuild  # could be used to omit build cache.
rush bundle   # Will prepare bundles.
rush package  # Will build all webpack packages.
rush validate # Will validate all sources with typescript and generate d.ts files required for ts-node execution.
rush svelte-check # Optional. svelte files validation using svelte-check.
rush docker:build   # Will build Docker containers for all applications in the local Docker environment.
rush docker:up # Will set up all the containers
```

Be aware `rush docker:build` will automatically execute all required phases like build, bundle, package.

> **Note:** For resource-constrained machines, you can use the minified variants `rush docker:min` and `rush docker:up:min` to build and run only the required services (excludes hulypulse, redis, process, backup, rating, preview, link-preview, elastic, fulltext, payment, stats, print, sign, hulygun, hulykvs).

Alternatively, you can just execute:

```bash
sh ./scripts/build.sh
```

By default, Docker volumes named dev_db, dev_elastic, and dev_files will be created for the MongoDB, Elasticsearch, and MinIO instances.

Add the following lines to your hosts file:

- **macOS / Linux:** `/etc/hosts`
- **Windows:** `C:\Windows\System32\drivers\etc\hosts`

```plain
127.0.0.1 huly.local
::1 huly.local
```

Accessing the URL <http://huly.local:8087> will lead you to the app in development mode.

Limitations:

- Local installation does not support sending emails, thus disabling functionalities such as password recovery and email notifications.

## Run in development mode

Development mode allows for live reloading and a smoother development process.

```bash
cd dev/prod
rush validate
rushx dev-server
```

Then go to <http://localhost:8080>

Select "Sign up" on the right panel and click the "Sign up with password" link at the bottom. Enter the new user's credentials, then proceed to create a workspace for them.

## Update project structure and database

If the project's structure is updated, it may be necessary to relink and rebuild the projects.

```bash
rush update
rush build
```

## Troubleshooting

If a build fails, but the code is correct, try to delete the [build cache](https://rushjs.io/pages/maintainer/build_cache/) and retry.

```bash
# from the project root
rm -rf common/temp/build-cache
```

## Build & Watch

For development purpose `rush build:watch` action could be used.

It includes build and validate phases in watch mode.

## Tests

### Unit tests

```bash
rush test # To execute all tests

rushx test # For individual test execution inside a package directory
```

### UI tests

```bash
cd ./tests
rush build
rush bundle
rush docker:build
## creates test Docker containers and sets up test database
./prepare.sh
## runs UI tests
rushx uitest
```

To execute tests in the development environment, please follow these steps:

```bash
cd ./tests
./create-local.sh ## use ./restore-local.sh if you only want to restore the workspace to a predefined initial state for sanity.
cd ./sanity
rushx dev-uitest # To execute all tests against the development environment.
rushx dev-debug -g 'pattern' # To execute tests in debug mode with only the matching test pattern.
```

## Package publishing

```bash
node ./common/scripts/bump.js -p projectName
```

## Native Windows build

The repository can be built and run directly on Windows, without WSL. Build and run scripts are written in bash; on Windows they are executed with Git Bash through `common/scripts/bash.js`, so no extra setup is needed beyond the usual prerequisites:

- [Git for Windows](https://git-scm.com/download/win) (it provides Git Bash). If it is installed in a non-standard location and `git` is not on `PATH`, set `GIT_BASH` to the full path of `bash.exe`, e.g. `C:\Program Files\Git\bin\bash.exe`.
- Node.js, Rush and Docker Desktop as described in [Pre-requisites](#pre-requisites).

Run `rush` and `rushx` commands from any shell (PowerShell, cmd or Git Bash).

Notes for contributors:

- Do not put bash syntax (`$(...)`, `rm -rf`, `cp`, `|| true`, `>/dev/null`, single quotes) directly into `package.json` scripts: Windows runs them with `cmd.exe`. Put such a command into the `bashScripts` section of the same `package.json` and call it as `node <path-to-root>/common/scripts/bash.js --script <name>`.
- Call `.sh` files as `node <path-to-root>/common/scripts/bash.js <path-to-script>.sh [args]`, not directly.
- `.sh` files are always checked out with LF line endings (see `.gitattributes`).
- On Windows the wrapper disables Git Bash path conversion (`MSYS_NO_PATHCONV=1`), so arguments such as `UPLOAD_URL=/files` are passed as is.

## WSL build guide

This guide describes the nuances of building and running the application from source code located on your NTFS drive, which is accessible from both Windows and WSL.

### Prerequisites

#### Disk Space Requirements

Ensure you have sufficient disk space available:
- A fully deployed local application in clean Docker will consume slightly more than **35 GB** of WSL virtual disk space
- The application folder after build (sources + artifacts) will occupy **4.5 GB**

If there's insufficient space on your system drive (usually `C:\`), you can change the virtual disk location in Docker Settings → Resources → Advanced.

#### Docker WSL Integration

Make sure Docker is accessible from WSL:

1. Go to Docker Settings → Resources → Advanced → WSL Integration
2. Select the distribution where you'll be building and running the application
3. Verify integration works by running this command in WSL:
   ```bash
   docker run hello-world
   ```

### Common Issues and Solutions

#### Git Line Endings on Windows

Windows Git often automatically replaces line endings. Since most build scripts are `.sh` files, ensure your Windows checkout doesn't break them.

**Solution options:**
- Checkout from WSL instead of Windows
- Configure Git on Windows to disable auto-replacement:
  ```bash
  git config --global core.autocrlf false
  ```
  This disables auto-replacement for all repositories on your machine.

#### Elevated Privileges in WSL

Some commands in the instructions require elevated privileges when working in WSL. If you're using Ubuntu distribution, prefix commands with `sudo`:

```bash
sudo npm install -g @microsoft/rush
```

#### WSL Configuration

If the source code is located on a Windows NTFS drive, then edit the `/etc/wsl.conf` file in WSL (e.g., `sudo nano /etc/wsl.conf`) and add the following content if it doesn't exist:

```ini
[automount]
enabled = true
root = /mnt/
options = "metadata,umask=22,fmask=11"

[interop]
appendWindowsPath = false
```

However, we recommend storing the repository on a WSL disk, as this dramatically improves build and maintenance operations.

### Running the Application

After these preparations, the build instructions should work without issues.

#### Port Conflicts

When starting the application (`rush docker:up`), some network ports in Windows might be occupied. You can fix port mapping in the `\dev\docker-compose.yaml` file.

**Important:** Depending on which port you change, you'll need to:
1. Find what's using that port
2. Update the new address in the corresponding service configuration

<sub><sup>&copy; 2025 <a href="https://hardcoreeng.com">Hardcore Engineering Inc</a>.</sup></sub>
