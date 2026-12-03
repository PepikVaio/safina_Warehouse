window.safinaIsMobileDevice = () => {
  const userAgent = navigator.userAgent || "";
  return Boolean(
    navigator.userAgentData?.mobile ||
    /iPhone|iPad|iPod|Android|Mobile/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && navigator.maxTouchPoints > 1)
  );
};
document.documentElement.classList.toggle("mobile-device", window.safinaIsMobileDevice());

window.safinaIsStandalone = () =>
  Boolean(navigator.standalone) || window.matchMedia("(display-mode: standalone)").matches;
window.safinaInstallPrompt = null;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  window.safinaInstallPrompt = event;
});

const manifestLink = document.createElement("link");
manifestLink.rel = "manifest";
if (location.hash.startsWith("#invite=")) {
  const appRoot = new URL("./", location.href).href;
  const inviteManifest = {
    id: appRoot,
    name: "Safina - Warehouse",
    short_name: "Regál - T6",
    lang: "cs-CZ",
    start_url: location.href,
    scope: appRoot,
    display: "standalone",
    background_color: "#f5f7fa",
    theme_color: "#172033",
    icons: [
      { src: new URL("./assets/images/notification-192.png", location.href).href, sizes: "192x192", type: "image/png", purpose: "any maskable" },
      { src: new URL("./assets/images/notification-512.png", location.href).href, sizes: "512x512", type: "image/png", purpose: "any maskable" }
    ]
  };
  const manifestBlob = new Blob([JSON.stringify(inviteManifest)], { type: "application/manifest+json" });
  manifestLink.href = URL.createObjectURL(manifestBlob);
} else {
  manifestLink.href = "./manifest.webmanifest";
}
document.head.appendChild(manifestLink);

const cacheVersion = Date.now();
const fileList = element => element.dataset.htmlFiles.trim().split(/\s+/).filter(Boolean);

async function loadFiles(files) {
  return Promise.all(files.map(async file => {
    const response = await fetch(`${file}?v=${cacheVersion}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Nepodařilo se načíst ${file}: ${response.status}`);
    return response.text();
  }));
}

async function loadScreens() {
  try {
    const [tabs, filters, dialogs, templates] = await Promise.all([
      loadFiles(fileList(document.getElementById("appTabs"))),
      loadFiles(fileList(document.getElementById("appFilters"))),
      loadFiles(fileList(document.getElementById("appScreens"))),
      loadFiles(fileList(document.getElementById("appTemplates")))
    ]);

    const pageHeadings = document.getElementById("pageHeadingHost");
    const appView = document.getElementById("appView");
    tabs.forEach(html => {
      const tabTemplate = document.createElement("template");
      tabTemplate.innerHTML = html;
      const heading = tabTemplate.content.querySelector("[data-page-heading]");
      const view = tabTemplate.content.querySelector(".view");
      if (!heading || !view) throw new Error("Záložka musí obsahovat záhlaví i seznam.");
      pageHeadings.appendChild(heading);
      appView.appendChild(view);
    });
    document.getElementById("appFilters").innerHTML = filters.join("\n");
    document.getElementById("appScreens").innerHTML = dialogs.join("\n");
    document.getElementById("appTemplates").innerHTML = templates.join("\n");

    const qrScript = document.createElement("script");
    qrScript.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    document.body.appendChild(qrScript);
    loadApp();
  } catch (error) {
    showLoadError(error.message);
  }
}

function loadApp() {
  document.body.dataset.appScripts
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .forEach(file => {
      const script = document.createElement("script");
      script.async = false;
      script.src = `${file}?v=${cacheVersion}`;
      script.onerror = () => showLoadError(`Nepodařilo se načíst ${file}.`);
      document.body.appendChild(script);
    });
}

function showLoadError(message) {
  const loader = document.getElementById("toast");
  loader.textContent = message;
  loader.classList.add("show");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", loadScreens, { once: true });
} else {
  loadScreens();
}
