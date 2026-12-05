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

    [
      ["výběrů seznamů",mountListSelects],
      ["hledání",mountSearchFields],
      ["hlaviček dialogů",mountDialogHeaders],
      ["filtrů",mountFilterShells],
      ["patiček dialogů",mountDialogFooters]
    ].forEach(([name,mount])=>{
      try {
        mount();
      } catch(error) {
        console.error(`Nepodařilo se sestavit ${name}:`,error);
        showLoadError(`Nepodařilo se připravit ${name}: ${error.message}`);
      }
    });

    const qrScript = document.createElement("script");
    qrScript.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    document.body.appendChild(qrScript);
    loadApp();
  } catch (error) {
    showLoadError(error.message);
  }
}

function mountSearchFields() {
  const template=document.getElementById("searchFieldTemplate");
  if(!template) return;

  document.querySelectorAll("[data-search-field]").forEach(config=>{
    const field=template.content.firstElementChild.cloneNode(true);
    const input=field.querySelector("input");
    if(config.dataset.searchId) input.id=config.dataset.searchId;
    input.placeholder=config.dataset.searchPlaceholder||"Hledat…";
    input.setAttribute("aria-label",config.dataset.searchLabel||"Hledat");
    if(config.dataset.searchAutocomplete) input.autocomplete=config.dataset.searchAutocomplete;
    config.replaceWith(field);
  });
}

function mountListSelects(root=document) {
  const template=document.getElementById("listSelectTemplate");
  if(!template) return;

  root.querySelectorAll("template[data-list-select]").forEach(config=>{
    const select=template.content.firstElementChild.cloneNode(true);
    if(config.dataset.selectId) select.id=config.dataset.selectId;
    if(config.dataset.selectClass) select.className=config.dataset.selectClass;
    select.setAttribute("aria-label",config.dataset.selectLabel||"Výběr");
    if(config.dataset.filterView) select.dataset.filterView=config.dataset.filterView;
    if(config.dataset.permission) select.dataset.permission=config.dataset.permission;
    config.content.querySelectorAll("option").forEach(option=>select.append(option.cloneNode(true)));
    config.replaceWith(select);
  });
}

function mountDialogHeaders() {
  const template=document.getElementById("dialogHeaderTemplate");
  if(!template) return;

  document.querySelectorAll("template[data-dialog-header]").forEach(config=>{
    const header=template.content.firstElementChild.cloneNode(true);
    const eyebrow=header.querySelector("[data-header-eyebrow]");
    const title=header.querySelector("[data-header-title]");
    const subtitle=header.querySelector("[data-header-subtitle]");
    eyebrow.textContent=config.dataset.headerEyebrow||"";

    if(config.dataset.headerTitleFirstId||config.dataset.headerTitleLastId) {
      title.replaceChildren();
      for(const id of [config.dataset.headerTitleFirstId,config.dataset.headerTitleLastId]) {
        if(!id) continue;
        const name=document.createElement("span");
        name.id=id;
        name.textContent="—";
        title.append(name);
      }
    } else {
      title.textContent=config.dataset.headerTitle||"";
      if(config.dataset.headerTitleId) title.id=config.dataset.headerTitleId;
    }

    if(config.dataset.headerSubtitleId||config.dataset.headerSubtitle!==undefined||config.hasAttribute("data-header-subtitle-empty")) {
      if(config.dataset.headerSubtitleId) subtitle.id=config.dataset.headerSubtitleId;
      subtitle.textContent=config.dataset.headerSubtitle||"";
    } else {
      subtitle.remove();
    }

    const image=header.querySelector("[data-header-image]");
    if(config.dataset.headerImageSrc) {
      image.src=config.dataset.headerImageSrc;
      image.alt=config.dataset.headerImageAlt||"";
      if(config.dataset.headerImageClass) image.classList.add(...config.dataset.headerImageClass.split(/\s+/).filter(Boolean));
      image.classList.remove("hidden");
    } else {
      image.remove();
    }

    const close=header.querySelector("[data-header-close]");
    if(config.dataset.closeDialog) {
      if(config.dataset.headerCloseId) close.id=config.dataset.headerCloseId;
      close.dataset.closeDialog=config.dataset.closeDialog;
      if(config.dataset.closeAction) close.dataset.closeAction=config.dataset.closeAction;
    } else {
      close.remove();
    }

    config.replaceWith(header);
  });
}

function mountFilterShells() {
  const template=document.getElementById("filterPopoverTemplate");
  if(!template) return;

  document.querySelectorAll("[data-filter-shell]").forEach(config=>{
    const view=config.dataset.filterView;
    if(!view) return;
    const prefix=view;

    const shell=template.content.firstElementChild.cloneNode(true);
    shell.id=`${prefix}FilterControl`;
    shell.dataset.filterView=view;
    if(config.dataset.permission) shell.dataset.permission=config.dataset.permission;

    const toggle=shell.querySelector("[data-filter-toggle]");
    toggle.id=`${prefix}FilterToggle`;
    toggle.setAttribute("aria-controls",`${prefix}FilterPopover`);
    shell.querySelector("[data-filter-title]").textContent=config.dataset.filterTitle||"Filtr";
    shell.querySelector("[data-filter-count]").id=`${prefix}FilterCount`;

    const popover=shell.querySelector("[data-filter-popover]");
    popover.id=`${prefix}FilterPopover`;
    popover.setAttribute("aria-label",config.dataset.filterLabel||config.dataset.filterTitle||"Filtr");

    const fields=shell.querySelector("[data-filter-fields]");
    [...config.children]
      .filter(child=>child.classList.contains("field"))
      .forEach(field=>fields.append(field));

    // The filter actions live inside the nested footer template's content,
    // so query that fragment directly before it is mounted into the page.
    const footerConfig=config.querySelector("template[data-dialog-footer]");
    const close=footerConfig?.content.querySelector("[data-filter-close]");
    const clear=footerConfig?.content.querySelector("[data-filter-clear]");
    const apply=footerConfig?.content.querySelector("[data-filter-apply]");
    if(!close||!clear||!apply) throw new Error("Šablona filtru neobsahuje všechna tlačítka akcí.");
    close.id=`${prefix}FilterClose`;
    clear.id=`${prefix}FilterClear`;
    apply.id=`${prefix}FilterApply`;
    shell.querySelector("[data-filter-actions-host]").append(footerConfig);

    config.replaceWith(shell);
  });
}

function mountDialogFooters() {
  const template=document.getElementById("dialogFooterTemplate");
  if(!template) return;

  document.querySelectorAll("template[data-dialog-footer]").forEach(config=>{
    const layout=config.dataset.dialogFooter||"right";
    const footer=template.content.firstElementChild.cloneNode(true);
    const left=footer.querySelector("[data-footer-left-slot]");
    const right=footer.querySelector("[data-footer-right-slot]");
    const source=config.content;
    const appendContents=(from,to)=>{
      while(from?.firstChild) to.append(from.firstChild);
    };

    (config.dataset.footerClass||"").split(/\s+/).filter(Boolean).forEach(name=>footer.classList.add(name));

    if(layout==="split") {
      footer.classList.add("dialog-footer--split");
      appendContents(source.querySelector("[data-footer-left]"),left);
      appendContents(source.querySelector("[data-footer-right]"),right);
      if(!left.childNodes.length) left.remove();
      if(!right.childNodes.length) right.remove();
    } else if(layout==="part-detail") {
      footer.classList.add("dialog-footer--part-detail");
      const leftGroup=document.createElement("div");
      leftGroup.className="detail-qr-action";
      const rightGroup=document.createElement("div");
      rightGroup.className="detail-main-actions";
      appendContents(source.querySelector("[data-footer-left]"),leftGroup);
      appendContents(source.querySelector("[data-footer-right]"),rightGroup);
      footer.replaceChildren(leftGroup,rightGroup);
    } else if(layout==="full") {
      appendContents(source.querySelector("[data-footer-content]"),footer);
    } else {
      appendContents(source.querySelector("[data-footer-right]"),footer);
    }

    config.replaceWith(footer);
  });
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
