# chaso-local-dev

Versioned local development environment for fast setup on a new machine.

This repo is meant to be your personal "local infra as code" baseline:

- terminal preferences
- Git defaults
- VS Code settings and extension recommendations
- backend runtime notes for Python, .NET, and Node via `nvm`
- Docker Compose services for common local dependencies
- a single Postgres instance shared by app workloads and Keycloak
- optional profiles for extra local tooling so the default stack stays lean

## What is included

- [`dotfiles/`](./dotfiles/): versionable shell and Git config
- [`vscode/`](./vscode/): user settings and extension recommendations
- [`vscode/profiles/`](./vscode/profiles/): importable profile presets
- [`docker/`](./docker/): local services stack for backend work
- [`scripts/`](./scripts/): bootstrap and symlink helpers
- [`docs/`](./docs/): current machine audit and setup notes

## Quick start

1. Review the files in [`dotfiles/`](./dotfiles/), [`vscode/`](./vscode/), and [`docker/`](./docker/).
2. Copy the environment file:

```bash
cp docker/.env.example docker/.env
```

3. Link the versioned dotfiles into your home directory:

```bash
bash scripts/link-dotfiles.sh
```

4. Start the local services stack after Docker Desktop WSL integration is enabled:

```bash
docker compose --env-file docker/.env -f docker/docker-compose.yml up -d
```

## Caddy Dashboard

Start the Caddy proxy profile to open the local services dashboard:

```bash
docker compose --env-file docker/.env -f docker/docker-compose.yml --profile proxy up -d --build
```

Open `http://localhost` (or `http://localhost:${CADDY_HTTP_PORT}` when using a non-default Caddy port). The dashboard discovers every named site from the Caddyfile and imported files under `docker/caddy/sites/`, including sites whose upstreams are unavailable. It shows each route's URL, favicon discovered from the site's HTML when declared, proxy target, and Online/Offline status.

Reachability checks are sent through Caddy with each configured hostname and check the site root plus paths declared in its Caddy matchers. A 5xx response or failed request marks the site Offline and displays the failing status/path. The dashboard does not inspect Docker containers or add host/DNS entries; a site's hostname must still resolve on your machine to open its link. After changing Caddy routes, restart Caddy so the proxy loads the updated configuration:

```bash
docker compose --env-file docker/.env -f docker/docker-compose.yml --profile proxy restart caddy
```

To run the dashboard Node server directly on the host instead of through its container, keep Caddy running and start the server from the repository root:

```bash
docker compose --env-file docker/.env -f docker/docker-compose.yml --profile proxy up -d caddy
node docker/caddy/dashboard/server.js
```

Open `http://localhost:8980`. In host mode, the server uses the Caddy image through Docker to adapt the Caddyfile, and probes Caddy at `127.0.0.1:${CADDY_HTTP_PORT}`. It reads `LOCAL_BASE_DOMAIN` and `CADDY_HTTP_PORT` from `docker/.env` when they are not already exported. `CADDYFILE` is optional; it defaults to `docker/caddy/Caddyfile` when run from the repository root.

See [`docs/services.md`](./docs/services.md) for local URL and hosts-file setup, and [`docker/caddy/sites/README.md`](./docker/caddy/sites/README.md) for adding routes.

## Docker In WSL2

If WSL shows `The command 'docker' could not be found in this WSL 2 distro`, enable Docker Desktop integration for your distro in Windows.

1. Install or open Docker Desktop on Windows.
2. In Docker Desktop, open `Settings`.
3. In `General`, make sure `Use WSL 2 based engine` is enabled.
4. In `Resources` > `WSL Integration`, enable integration for your Ubuntu distro.
5. Click `Apply & Restart`.
6. Back in WSL, verify Docker is available:

```bash
docker version
docker context ls
```

If your distro is not the default WSL distro, Docker says integration is enabled by default only for the default distro. You can check or change that from Windows PowerShell:

```powershell
wsl --list --verbose
wsl --set-default Ubuntu
```

If Docker Desktop is in Windows container mode, switch it back to Linux containers before retrying.

References:

- [Docker Desktop WSL 2 backend](https://docs.docker.com/docker-for-windows/wsl-tech-preview/)
- [Docker Desktop settings on Windows](https://docs.docker.com/desktop/settings-and-maintenance/settings/)

## Current direction

The initial baseline reflects your current machine:

- Bash shell
- `oh-my-posh`
- `nvm` with Node 20 as default
- Python 3.10
- .NET SDK 10.0.103
- VS Code with Python, C#, Copilot, ChatGPT, and Vitest-related tooling

See [Current Environment Audit](./docs/current-environment-audit.md) for the captured inventory and follow-up recommendations.
