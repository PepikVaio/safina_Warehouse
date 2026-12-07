// NASTAVENÍ A PŘIHLÁŠENÍ
// =========================================================

function fillSettings(p) {
  const token=$("accessToken");
  if(token) token.value=p.token||"";
}

function openSettings() {
  fillSettings(profile());
  updateUserSettings();

  const dialog=currentUser
    ? $("settingsDialog")
    : $("loginDialog");

  if(dialog && !dialog.open) {
    openDialog(dialog);
  }
}

async function saveSettings(e) {
  e.preventDefault();

  const token=$("accessToken")?.value.trim();

  if(!token) {
    toast("Vlož GitHub token.");
    return;
  }

  localStorage.setItem(PROFILE_KEY,JSON.stringify({token}));

  try {
    const allowed=await loadAll();

    if(!allowed) {
      openSettings();
      return;
    }

    $("loginDialog")?.close();
    updateUserSettings();
    toast("Přístup byl uložen.");
    void maybeShowPushSetupDialog();

  } catch(err) {
    setState("Chyba připojení");
    toast(err.message);
    openSettings();
  }
}


// =========================================================
// GITHUB API
// =========================================================

function apiHeaders() {
  const p=profile();

  return {
    "Accept":"application/vnd.github+json",
    "Authorization":`Bearer ${p.token}`,
    "X-GitHub-Api-Version":"2022-11-28",
    "Content-Type":"application/json"
  };
}

function apiUrl(path,repoName=REPO_NAME) {
  return `https://api.github.com/repos/${encodeURIComponent(REPO_OWNER)}/${encodeURIComponent(repoName)}/contents/${path.split("/").map(encodeURIComponent).join("/")}`;
}

async function apiGet(path,repoName=REPO_NAME,includeLargeContent=true) {
  const r=await fetch(apiUrl(path,repoName),{
    headers:{...apiHeaders(),Accept:"application/vnd.github.object+json"},
    cache:"no-store"
  });

  if(r.status===404) return null;

  const j=await r.json();

  if(!r.ok) throw new Error(j.message||`GitHub API: ${r.status}`);

  // GitHub omits the content for files above 1 MB unless the raw media type is requested.
  if(
    includeLargeContent&&
    j.type==="file"&&
    j.size>1024*1024&&
    (!j.content||j.encoding==="none")
  ) {
    const headers={...apiHeaders(),Accept:"application/vnd.github.raw+json"};
    const raw=await fetch(apiUrl(path,repoName),{headers,cache:"no-store"});

    if(!raw.ok) {
      let message="";
      try {
        message=(await raw.json()).message||"";
      } catch {}
      throw new Error(message||`Stažení většího souboru z GitHubu selhalo (${raw.status}).`);
    }

    j.content=encodeContent(await raw.text());
    j.encoding="base64";
  }

  return j;
}

function decodeContent(s) {
  const binary=atob(s.replace(/\n/g,""));
  const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));

  return new TextDecoder().decode(bytes);
}

function encodeContent(s) {
  const bytes=new TextEncoder().encode(s);
  let binary="";

  bytes.forEach(b=>binary+=String.fromCharCode(b));

  return btoa(binary);
}

function openWarehouseCache() {
  return new Promise((resolve,reject)=>{
    if(!window.indexedDB) {
      reject(new Error("IndexedDB is unavailable"));
      return;
    }

    const request=indexedDB.open("safina-warehouse-cache",1);
    request.onupgradeneeded=()=>{
      if(!request.result.objectStoreNames.contains("files")) {
        request.result.createObjectStore("files",{keyPath:"path"});
      }
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
}

async function getCachedJson(path,sha) {
  try {
    const db=await openWarehouseCache();
    return await new Promise(resolve=>{
      const request=db.transaction("files","readonly").objectStore("files").get(path);
      request.onsuccess=()=>{
        const record=request.result;
        db.close();
        resolve(record?.sha===sha?record.value:null);
      };
      request.onerror=()=>{
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

async function setCachedJson(path,sha,value) {
  try {
    const db=await openWarehouseCache();
    await new Promise(resolve=>{
      const transaction=db.transaction("files","readwrite");
      transaction.oncomplete=resolve;
      transaction.onerror=resolve;
      transaction.onabort=resolve;
      transaction.objectStore("files").put({path,sha,value});
    });
    db.close();
  } catch {}
}

async function clearWarehouseCache() {
  try {
    const db=await openWarehouseCache();
    await new Promise(resolve=>{
      const transaction=db.transaction("files","readwrite");
      transaction.oncomplete=resolve;
      transaction.onerror=resolve;
      transaction.onabort=resolve;
      transaction.objectStore("files").clear();
    });
    db.close();
  } catch {}
}

async function fetchRawJson(path) {
  const headers={...apiHeaders(),Accept:"application/vnd.github.raw+json"};
  const response=await fetch(apiUrl(path),{headers,cache:"no-store"});

  if(!response.ok) {
    let message="";
    try {
      message=(await response.json()).message||"";
    } catch {}
    throw new Error(message||`Stažení ${path} z GitHubu selhalo (${response.status}).`);
  }

  return response.text();
}

async function readJson(path,fallback) {
  const f=await apiGet(path,REPO_NAME,false);

  if(!f) return {value:fallback,sha:null};

  if(f.size>1024*1024) {
    const cached=await getCachedJson(path,f.sha);
    if(cached!==null) return {value:cached,sha:f.sha};
  }

  const text=f.content&&f.encoding!=="none"
    ? decodeContent(f.content)
    : await fetchRawJson(path);
  const value=JSON.parse(text);

  if(f.size>1024*1024) {
    setCachedJson(path,f.sha,value);
  }

  return {value,sha:f.sha};
}

async function localCatalogFallback() {
  if(!["localhost","127.0.0.1"].includes(location.hostname)) {
    return {costCenters:[],devices:[],types:[],suppliers:[],racks:[],currencies:[],units:[]};
  }
  try {
    const response=await fetch(`catalogs.json?v=${Date.now()}`,{cache:"no-store"});
    if(!response.ok) return {costCenters:[],devices:[],types:[],suppliers:[],racks:[],currencies:[],units:[]};
    return await response.json();
  } catch {
    return {costCenters:[],devices:[],types:[],suppliers:[],racks:[],currencies:[],units:[]};
  }
}

async function sha256Token(token) {
  if(!window.crypto?.subtle) {
    throw new Error("Pro výpočet SHA-256 je potřeba zabezpečené připojení HTTPS.");
  }

  const bytes=new TextEncoder().encode(token);
  const digest=await crypto.subtle.digest("SHA-256",bytes);

  return [...new Uint8Array(digest)]
    .map(b=>b.toString(16).padStart(2,"0"))
    .join("");
}


// =========================================================
// OVĚŘENÍ ROLE A STAVU ÚČTU
// =========================================================

async function loadRole() {
  // During a background recheck, keep the verified identity and role visible.
  // Clearing them here temporarily hides role-specific controls (including the
  // notification badge) every time data is refreshed.
  const hadVerifiedAccount=!!currentUser&&hasActiveAccess();
  accountResolved=false;
  if(!hadVerifiedAccount) {
    currentRole="read";
    currentUser=null;
    currentUserTokenHash=null;
    currentLastLogin=null;
    currentAccessStatus="";
  }
  updateIdentity();
  applyPermissions();
  setState("Ověřuji uživatele…");

  try {
    const p=profile();
    const [usersFile,tokenHash]=await Promise.all([
      apiGet("users.json"),
      sha256Token(p.token)
    ]);

    if(!usersFile?.content) {
      throw new Error("Nelze načíst users.json. Zkontroluj přístupový token, oprávnění k repozitáři a soubor v kořeni výchozí větve.");
    }

    const data=JSON.parse(decodeContent(usersFile.content));

    const match=(Array.isArray(data.users)?data.users:[]).find(
      u=>typeof u.tokenHash==="string"&&u.tokenHash.toLowerCase()===tokenHash
    );

    usersData=data;
    usersFileSha=usersFile.sha;

    if(!match) {
      currentRole="read";
      currentUser=null;
      currentUserTokenHash=null;
      currentAccessStatus="removed";
      return false;
    }

    if(!match.firstName||!match.lastName) {
      throw new Error("Uživatel v users.json nemá vyplněné jméno a příjmení.");
    }

    if(!["read","write","supervisor","admin"].includes(match.role)) {
      throw new Error("Uživatel v users.json má neplatnou roli.");
    }

    currentUser={
      firstName:match.firstName,
      lastName:match.lastName
    };

    currentRole=match.role;
    currentUserTokenHash=tokenHash;

    const loginKey=`sklad-last-login-${tokenHash}`;

    if(!isUserActive(match)) {
      currentAccessStatus="deactive";
      currentLastLogin=localStorage.getItem(loginKey);
      return false;
    }

    currentLastLogin=new Date().toISOString();
    localStorage.setItem(loginKey,currentLastLogin);

    return true;
  } catch(error) {
    currentRole="read";
    currentUser=null;
    currentUserTokenHash=null;
    currentAccessStatus="error";
    throw error;
  } finally {
    accountResolved=true;
    updateIdentity();
    applyPermissions();
  }
}


// =========================================================
// NAČTENÍ DAT
// =========================================================

async function loadAll() {
  toast("Ověřuji uživatele na GitHubu…",0);
  stockLoadMessage="Ověřuji přístup k účtu…";
  setState("Ověřuji přístup…");
  render();

  let allowed;
  try {
    allowed=await loadRole();
  } catch(error) {
    hideToast();
    stockLoadMessage="Účet se nepodařilo ověřit.";
    render();
    throw error;
  }

  if(!allowed) {
    parts=[];
    historyItems=[];
    wishlistItems=[];
    orderItems=[];
    movementRequests=[];
    pushSubscriptionItems=[];
    stockLoadMessage=currentAccessStatus==="deactive"
      ? "Přístup uživatele je deaktivovaný."
      : "Přístup do skladu není aktivní.";
    fileState={data:null,history:null,wishlist:null,orders:null,movementRequests:null,pushSubscriptions:null,catalogs:null};

    setState(
      currentAccessStatus==="deactive"
        ? "Deaktivováno"
        : "Přístup odebrán"
    );

    applyPermissions();
    render();
    updateUserSettings();
    hideToast();

    return false;
  }

  setState(`Ověřeno · ${roleLabel(currentRole)} · načítám notifikace…`);
  updateIdentity();
  applyPermissions();
  updateNotificationBadge();
  stockLoadMessage="Načítám notifikace…";
  render();
  await new Promise(resolve=>requestAnimationFrame(()=>resolve()));

  let m,ps;
  try {
    toast("Načítám notifikace z GitHubu…",0);
    [m,ps]=await Promise.all([
      (canReviewMovementRequests()||isSupervisor())
        ? readJson("movement-requests.json",{items:[]})
        : Promise.resolve({value:{items:[]},sha:null}),
      canReviewMovementRequests()
        ? readJson("push-subscriptions.json",{subscriptions:[]})
        : Promise.resolve({value:{subscriptions:[]},sha:null})
    ]);
  } catch(error) {
    hideToast();
    stockLoadMessage="Notifikace se nepodařilo načíst.";
    render();
    throw error;
  }

  movementRequests=m.value.items||[];
  pushSubscriptionItems=Array.isArray(ps.value.subscriptions)?ps.value.subscriptions:[];
  fileState.movementRequests=m.sha;
  fileState.pushSubscriptions=ps.sha;
  updateNotificationBadge();
  await updatePushNotificationButton();

  setState(`Ověřeno · ${roleLabel(currentRole)} · načítám sklad…`);
  stockLoadMessage="Načítám položky skladu…";
  toast("Načítám položky skladu z GitHubu…",0);
  render();
  await new Promise(resolve=>requestAnimationFrame(()=>resolve()));

  let d,h,w,o,c,localCatalogs={};
  try {
    localCatalogs=await localCatalogFallback();
    [d,h,w,o,c]=await Promise.all([
      readJson("data.json",{parts:[]}),
      readJson("history.json",{items:[]}),
      readJson("wishlist.json",{items:[]}),
      readJson("orders.json",{items:[]}),
      readJson("catalogs.json",localCatalogs)
    ]);
  } catch(error) {
    hideToast();
    stockLoadMessage="Sklad se nepodařilo načíst.";
    render();
    throw error;
  }

  parts=(d.value.parts||[]).map(p=>({
    ...p,
    locations:(p.locations||[]).map(l=>({
      ...l,
      stockedAt:l.stockedAt||p.stockedAt||""
    }))
  }));

  historyItems=h.value.items||[];
  wishlistItems=w.value.items||[];
  orderItems=Array.isArray(o.value.items)?o.value.items:[];
  catalogsData={
    costCenters:Array.isArray(c.value.costCenters)?c.value.costCenters:[],
    devices:Array.isArray(c.value.devices)?c.value.devices:[],
    types:Array.isArray(c.value.types)?c.value.types:[],
    suppliers:Array.isArray(c.value.suppliers)?c.value.suppliers:[],
    racks:Array.isArray(c.value.racks)
      ?c.value.racks
      :Array.isArray(localCatalogs.racks)?localCatalogs.racks:[],
    currencies:Array.isArray(c.value.currencies)
      ?c.value.currencies
      :Array.isArray(localCatalogs.currencies)?localCatalogs.currencies:[],
    units:Array.isArray(c.value.units)
      ?c.value.units
      :Array.isArray(localCatalogs.units)?localCatalogs.units:[]
  };

  if(isSupervisor()) {
    const ownName=`${currentUser.firstName} ${currentUser.lastName}`;
    const knownRequestIds=new Set(historyItems.map(item=>item.requestId).filter(Boolean));
    movementRequests
      .filter(request=>request.status==="pending"&&request.type==="out"&&request.requestedBy===ownName&&!knownRequestIds.has(request.id))
      .forEach(request=>{
        const part=parts.find(item=>item.id===request.partId);
        const location=part?.locations.find(item=>
          String(item.rack||"").toLocaleLowerCase("cs-CZ")===String(request.location?.rack||"").toLocaleLowerCase("cs-CZ")&&
          String(item.box||"").toLocaleLowerCase("cs-CZ")===String(request.location?.box||"").toLocaleLowerCase("cs-CZ")
        );
        if(!part||!location) return;
        location.qty=Math.max(0,Number(location.qty||0)-(Number(request.qty)||0));
        historyItems.push({
          requestId:request.id,
          status:"pending",
          at:request.requestedAt,
          user:request.requestedBy,
          type:"out",
          partId:part.id,
          partName:part.name,
          location:formatLocation(location),
          qty:request.qty
        });
        knownRequestIds.add(request.id);
      });
  }

  fileState={
    data:d.sha,
    history:h.sha,
    wishlist:w.sha,
    orders:o.sha,
    movementRequests:m.sha,
    pushSubscriptions:ps.sha,
    catalogs:c.sha
  };

  stockLoadMessage="";
  setState(`GitHub · ${roleLabel(currentRole)}`);

  applyPermissions();
  startNotificationPolling();
  hideToast();
  render();
  renderWishlist();
  updateUserSettings();

  return true;
}


