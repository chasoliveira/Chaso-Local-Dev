const { execFile } = require("node:child_process");
const { createServer, request: httpRequest } = require("node:http");
const { readFile } = require("node:fs/promises");
const { existsSync, readFileSync } = require("node:fs");
const path = require("node:path");

const inContainer = existsSync("/etc/caddy/Caddyfile");
const projectEnvPath = path.resolve(__dirname, "../../.env");
const projectEnv = existsSync(projectEnvPath)
    ? readFileSync(projectEnvPath, "utf8")
    : "";

function getConfigValue(name, fallback) {
    if (process.env[name] !== undefined) return process.env[name];
    const line = projectEnv.split(/\r?\n/).find((entry) => entry.startsWith(`${name}=`));
    if (!line) return fallback;

    let value = line.slice(name.length + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
    }
    return value;
}

const localBaseDomain = getConfigValue("LOCAL_BASE_DOMAIN", "local.test");
const port = Number(process.env.PORT || 8980);
const caddyHttpPort = Number(getConfigValue("CADDY_HTTP_PORT", "80"));
const caddyfile = inContainer
    ? process.env.CADDYFILE || "/etc/caddy/Caddyfile"
    : path.resolve(process.env.CADDYFILE || path.join(__dirname, "../Caddyfile"));
const sitesDirectory = inContainer
    ? process.env.CADDY_SITES_DIR || "/etc/caddy/sites"
    : path.resolve(process.env.CADDY_SITES_DIR || path.join(path.dirname(caddyfile), "sites"));
const caddyOrigin = new URL(
    process.env.CADDY_ORIGIN ||
        (inContainer ? "http://caddy" : `http://127.0.0.1:${caddyHttpPort}`),
);
const htmlPath = path.join(__dirname, "index.html");
const staticFiles = new Map([
    [
        "/styles.css",
        { file: "styles.css", contentType: "text/css; charset=utf-8" },
    ],
    [
        "/app.js",
        { file: "app.js", contentType: "text/javascript; charset=utf-8" },
    ],
]);
const cacheMs = 15_000;
let cachedSites = null;
let cacheExpiresAt = 0;

function adaptCaddyfile() {
    const adapter = process.env.CADDY_ADAPTER || (inContainer ? "caddy" : "docker");
    const adapterArgs = [
        "adapt",
        "--config",
        inContainer || adapter === "caddy" ? caddyfile : "/etc/caddy/Caddyfile",
        "--adapter",
        "caddyfile",
        "--pretty",
    ];
    const command = adapter === "docker" ? "docker" : "caddy";
    const args = adapter === "docker"
        ? [
            "run",
            "--rm",
            "--env",
            `LOCAL_BASE_DOMAIN=${localBaseDomain}`,
            "--volume",
            `${caddyfile}:/etc/caddy/Caddyfile:ro`,
            "--volume",
            `${sitesDirectory}:/etc/caddy/sites:ro`,
            "caddy:2.10-alpine",
            "caddy",
            ...adapterArgs,
        ]
        : adapterArgs;

    return new Promise((resolve, reject) => {
        execFile(
            command,
            args,
            { maxBuffer: 10 * 1024 * 1024 },
            (error, stdout, stderr) => {
                if (error) {
                    reject(new Error(stderr.trim() || error.message));
                    return;
                }
                try {
                    resolve(JSON.parse(stdout));
                } catch (parseError) {
                    reject(parseError);
                }
            },
        );
    });
}

function extractSites(config) {
    const byHost = new Map();

    function visit(value, inheritedHosts = [], inheritedPaths = []) {
        if (!value || typeof value !== "object") return;

        let hosts = inheritedHosts;
        let paths = inheritedPaths;
        if (Array.isArray(value.match)) {
            const matchedHosts = value.match.flatMap((matcher) =>
                Array.isArray(matcher.host) ? matcher.host : [],
            );
            const matchedPaths = value.match.flatMap((matcher) =>
                Array.isArray(matcher.path) ? matcher.path : [],
            );
            if (matchedHosts.length) hosts = matchedHosts;
            if (matchedPaths.length) {
                paths = [
                    ...new Set([
                        ...paths,
                        ...matchedPaths.map((path) =>
                            path.endsWith("*")
                                ? path.slice(0, -1) || "/"
                                : path,
                        ),
                    ]),
                ];
            }
        }

        const proxies =
            value.handler === "reverse_proxy" && Array.isArray(value.upstreams)
                ? value.upstreams
                      .map((upstream) => upstream.dial)
                      .filter((dial) => typeof dial === "string")
                : [];

        for (const host of hosts) {
            if (
                typeof host !== "string" ||
                host.includes("*") ||
                host.startsWith(":")
            )
                continue;
            const current = byHost.get(host) || {
                host,
                targets: new Set(),
                paths: new Set(["/"]),
            };
            for (const target of proxies) current.targets.add(target);
            for (const probePath of paths) current.paths.add(probePath);
            byHost.set(host, current);
        }

        for (const [key, child] of Object.entries(value)) {
            if (key === "match") continue;
            if (Array.isArray(child)) {
                for (const item of child) visit(item, hosts, paths);
            } else if (child && typeof child === "object") {
                visit(child, hosts, paths);
            }
        }
    }

    visit(config.apps?.http?.servers || {});
    return [...byHost.values()]
        .sort((a, b) => a.host.localeCompare(b.host))
        .map(({ host, targets, paths }) => ({
            host,
            url: `http://${host}${caddyHttpPort === 80 ? "" : `:${caddyHttpPort}`}`,
            description: targets.size
                ? `Proxies to ${[...targets].join(", ")}`
                : "Configured Caddy site",
            probePaths: [...paths],
        }));
}

async function getSites() {
    if (cachedSites && Date.now() < cacheExpiresAt) return cachedSites;
    cachedSites = extractSites(await adaptCaddyfile());
    cacheExpiresAt = Date.now() + cacheMs;
    return cachedSites;
}

function checkPath(host, path) {
    return new Promise((resolve) => {
        const request = httpRequest(
            {
                hostname: caddyOrigin.hostname,
                port: Number(caddyOrigin.port || 80),
                path,
                method: "GET",
                headers: { Host: host },
            },
            (response) => {
                response.resume();
                const statusCode = response.statusCode ?? null;
                console.log({ host, path, statusCode });
                resolve({ path, statusCode, online: statusCode !== null && statusCode < 500 });
            },
        );

        request.setTimeout(4000, () => request.destroy(new Error("Probe timed out")));
        request.on("error", () => resolve({ path, statusCode: null, online: false }));
        request.end();
    });
}

function fetchPage(host, requestPath, timeoutMs) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            resolve(result);
        };
        const chunks = [];
        let bodySize = 0;
        const maxBodySize = 512 * 1024;
        const timeout = setTimeout(() => request.destroy(new Error("Page request timed out")), timeoutMs);
        const request = httpRequest(
            {
                hostname: caddyOrigin.hostname,
                port: Number(caddyOrigin.port || 80),
                path: requestPath,
                method: "GET",
                headers: { Host: host, Accept: "text/html" },
            },
            (response) => {
                response.on("data", (chunk) => {
                    if (bodySize < maxBodySize) {
                        chunks.push(chunk.subarray(0, maxBodySize - bodySize));
                    }
                    bodySize += chunk.length;
                });
                response.on("end", () => finish({
                    statusCode: response.statusCode ?? null,
                    contentType: response.headers["content-type"] || "",
                    location: response.headers.location,
                    body: Buffer.concat(chunks).toString("utf8"),
                }));
            },
        );
        request.on("error", () => finish(null));
        request.end();
    });
}

function findFaviconUrl(html, documentUrl, siteUrl) {
    const candidates = [];
    const linkTags = html.match(/<link\b[^>]*>/gi) || [];
    const siteOrigin = new URL(siteUrl).origin;

    for (const tag of linkTags) {
        const attributes = {};
        const attributePattern = /\b([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
        for (const match of tag.matchAll(attributePattern)) {
            attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
        }

        const relations = (attributes.rel || "").toLowerCase().split(/\s+/);
        const priority = relations.includes("icon")
            ? 0
            : relations.some((relation) => relation.startsWith("apple-touch-icon"))
                ? 1
                : relations.includes("mask-icon")
                    ? 2
                    : -1;
        if (priority < 0 || !attributes.href) continue;

        const href = attributes.href
            .replace(/&amp;/gi, "&")
            .replace(/&quot;/gi, String.fromCharCode(34))
            .replace(/&#39;|&apos;/gi, "'");
        try {
            const iconUrl = new URL(href, documentUrl);
            if (iconUrl.origin === siteOrigin && ["http:", "https:"].includes(iconUrl.protocol)) {
                candidates.push({ priority, url: iconUrl.href });
            }
        } catch {
            continue;
        }
    }

    candidates.sort((left, right) => left.priority - right.priority);
    return candidates[0]?.url ?? null;
}

async function discoverFavicon(site) {
    const siteUrl = new URL(site.url);
    const deadline = Date.now() + 5000;
    let documentPath = "/";

    for (let redirects = 0; redirects <= 4; redirects += 1) {
        const remainingTime = deadline - Date.now();
        if (remainingTime <= 0) return null;

        const page = await fetchPage(site.host, documentPath, remainingTime);
        if (!page) return null;

        if (page.statusCode >= 300 && page.statusCode < 400 && page.location) {
            try {
                const destination = new URL(page.location, new URL(documentPath, siteUrl));
                if (destination.origin !== siteUrl.origin) return null;
                documentPath = `${destination.pathname}${destination.search}`;
                continue;
            } catch {
                return null;
            }
        }

        if (!page.contentType.toLowerCase().includes("text/html")) return null;
        const documentUrl = new URL(documentPath, siteUrl);
        return findFaviconUrl(page.body, documentUrl, site.url);
    }

    return null;
}

async function checkSite(site) {
    const results = await Promise.all(
        site.probePaths.map((path) => checkPath(site.host, path)),
    );
    const failure = results.find((result) => !result.online);
    const { probePaths, ...siteDetails } = site;
    return {
        ...siteDetails,
        online: !failure,
        statusCode: failure?.statusCode ?? results[0]?.statusCode ?? null,
        failedPath: failure?.path ?? null,
    };
}

const server = createServer(async (request, response) => {
    try {
        const requestUrl = new URL(request.url, "http://localhost");
        if (requestUrl.pathname === "/api/sites") {
            const sites = await getSites();
            const checkedSites = await Promise.all(
                sites.map(async (site) => {
                    const [health, faviconUrl] = await Promise.all([
                        checkSite(site),
                        discoverFavicon(site),
                    ]);
                    return { ...health, faviconUrl };
                }),
            );
            response.writeHead(200, {
                "content-type": "application/json; charset=utf-8",
                "cache-control": "no-store",
            });
            response.end(
                JSON.stringify({
                    sites: checkedSites,
                    checkedAt: new Date().toISOString(),
                }),
            );
            return;
        }

        const staticFile = staticFiles.get(requestUrl.pathname);
        if (staticFile) {
            response.writeHead(200, {
                "content-type": staticFile.contentType,
                "cache-control": "no-cache",
            });
            response.end(await readFile(path.join(__dirname, staticFile.file)));
            return;
        }

        if (
            requestUrl.pathname === "/" ||
            requestUrl.pathname === "/index.html"
        ) {
            response.writeHead(200, {
                "content-type": "text/html; charset=utf-8",
            });
            response.end(await readFile(htmlPath));
            return;
        }

        response.writeHead(404);
        response.end("Not found");
    } catch (error) {
        response.writeHead(500, {
            "content-type": "application/json; charset=utf-8",
        });
        response.end(JSON.stringify({ error: error.message }));
    }
});

server.listen(port, "0.0.0.0", () => {
    console.log(`Caddy dashboard listening on http://127.0.0.1:${port}`);
});
