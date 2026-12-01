# Caddy Dashboard Implementation Plan

## Goal

Replace the blank Caddy landing page with a dashboard that lists every HTTP site configured in the main Caddyfile and imported `sites/*.caddy` files. Each entry links to its configured URL, shows a short description and that URL's favicon, and displays an Online/Offline status based on an HTTP reachability check.

## Constraints and decisions

- Caddy configuration is the only source of site URLs; do not inspect Docker containers or Compose services.
- Include all configured sites, even when their upstream is unavailable.
- Use Caddy's own Caddyfile adapter to resolve imports, environment substitutions, and nested route structures rather than maintaining a fragile regex parser.
- Probe URLs from the dashboard backend and display failures as Offline. A probe failure means the URL did not respond successfully within the check policy; it does not diagnose the cause.
- The dashboard is the fallback/default HTTP site, so it requires no additional hostname or hosts-file entry.
- Favicon lookup uses the site's `/favicon.ico`; show a generic fallback if the site has no usable favicon.

## Incremental implementation

1. **Plan and architecture** — record scope, constraints, and implementation stages in this document.
2. **Dashboard service** — add a small service that runs Caddy's adapter against the mounted Caddy config, extracts configured hostnames, probes their URLs periodically/on request, and provides a JSON API plus static frontend.
3. **Dashboard UI** — render all discovered sites with link, favicon, description, and Online/Offline indicator; include loading, empty, and probe-error states.
4. **Caddy integration** — route unmatched/default requests to the dashboard while preserving all named site routes; mount config/site files into the dashboard service read-only.
5. **Documentation and verification** — document startup/access and the site-description metadata convention; validate config adaptation, endpoint output, and Compose configuration.

## Descriptions and icons

Descriptions are generated from the `reverse_proxy` upstreams in the adapted Caddy configuration (for example, “Proxies to keycloak:8080”). The hostname provides the card title. The page requests each site's `/favicon.ico` and uses a built-in fallback icon when one is unavailable. This avoids maintaining a second site registry.

## Status

- [x] Plan recorded
- [x] Dashboard service and API
- [x] Dashboard UI
- [x] Default Caddy route and Compose wiring
- [x] Documentation and validation
