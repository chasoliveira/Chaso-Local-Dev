const sitesElement = document.querySelector("#sites");
const summaryElement = document.querySelector("#summary");
const refreshButton = document.querySelector("#refresh");
const nameFilter = document.querySelector("#name-filter");
const statusFilter = document.querySelector("#status-filter");
const sortOrder = document.querySelector("#sort-order");
let allSites = [];

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function renderSite(site) {
  const card = makeElement("article", "card");
  const top = makeElement("div", "card-top");
  const favicon = makeElement("span", "favicon");
  const iconImage = document.createElement("img");
  const iconFallback = makeElement(
    "span",
    "favicon-fallback",
    site.host.slice(0, 1).toUpperCase(),
  );

  iconImage.alt = "";
  if (site.faviconUrl) {
    iconImage.src = site.faviconUrl;
    iconImage.addEventListener(
      "error",
      () => {
        iconImage.remove();
        iconFallback.style.display = "block";
      },
      { once: true },
    );
    favicon.append(iconImage, iconFallback);
  } else {
    iconFallback.style.display = "block";
    favicon.append(iconFallback);
  }

  const title = site.host
    .split(".")[0]
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
  const titleWrap = makeElement("div", "title-wrap");
  const link = makeElement("a", "title", title);
  link.href = site.url;
  link.target = "_blank";
  link.rel = "noreferrer";
  titleWrap.append(link, makeElement("div", "host", site.host));
  top.append(favicon, titleWrap);

  const bottom = makeElement("div", "card-bottom");
  const status = makeElement(
    "span",
    `status ${site.online ? "online" : "offline"}`,
  );
  status.append(
    makeElement("span", "dot"),
    document.createTextNode(site.online ? "Online" : "Offline"),
  );
  const statusCode =
    site.statusCode === null
      ? "No response"
      : `HTTP ${site.statusCode}${site.failedPath ? ` ${site.failedPath}` : ""}`;
  bottom.append(status, makeElement("span", "status-code", statusCode));
  card.append(top, makeElement("p", "description", site.description), bottom);
  return card;
}

function renderSites() {
  const query = nameFilter.value.trim().toLocaleLowerCase();
  const selectedStatus = statusFilter.value;
  const visibleSites = allSites.filter((site) => {
    const name = site.host.split(".")[0].replace(/[-_]+/g, " ");
    const matchesName = `${name} ${site.host}`.toLocaleLowerCase().includes(query);
    const matchesStatus =
      selectedStatus === "all" ||
      (site.online ? "online" : "offline") === selectedStatus;
    return matchesName && matchesStatus;
  });

  visibleSites.sort((left, right) => {
    if (sortOrder.value === "name") {
      return left.host.localeCompare(right.host);
    }
    return Number(right.online) - Number(left.online) || left.host.localeCompare(right.host);
  });

  sitesElement.replaceChildren();
  if (visibleSites.length) {
    sitesElement.append(...visibleSites.map(renderSite));
  } else {
    const message = allSites.length
      ? "No services match the current filters."
      : "No named HTTP sites were found in the Caddy configuration.";
    sitesElement.append(makeElement("div", "empty", message));
  }

  const onlineCount = allSites.filter((site) => site.online).length;
  summaryElement.textContent = `${visibleSites.length} of ${allSites.length} sites shown · ${onlineCount} online`;
}

async function refreshSites() {
  refreshButton.disabled = true;
  summaryElement.textContent = "Checking configured sites…";

  try {
    const response = await fetch("/api/sites", { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload.error || `Request failed (${response.status})`);
    }

    allSites = payload.sites || [];
    renderSites();
  } catch (error) {
    sitesElement.replaceChildren(
      makeElement("div", "error", `Unable to load Caddy sites: ${error.message}`),
    );
    summaryElement.textContent = "Dashboard check failed";
  } finally {
    refreshButton.disabled = false;
  }
}

refreshButton.addEventListener("click", refreshSites);
nameFilter.addEventListener("input", renderSites);
statusFilter.addEventListener("change", renderSites);
sortOrder.addEventListener("change", renderSites);
refreshSites();
setInterval(refreshSites, 30_000);
