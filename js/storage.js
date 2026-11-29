// UKLÁDÁNÍ SOUBORŮ
// =========================================================

let movementSavePending=false;
let movementSaveRunning=false;
let wishlistSavePending=false;
let wishlistSaveRunning=false;
let commitQueue=Promise.resolve();
let manualCommitCount=0;

async function gitBlobSha(content) {
  const data=new TextEncoder().encode(content);
  const header=new TextEncoder().encode(`blob ${data.length}\0`);
  const blob=new Uint8Array(header.length+data.length);
  blob.set(header);
  blob.set(data,header.length);
  const digest=await crypto.subtle.digest("SHA-1",blob);

  return [...new Uint8Array(digest)]
    .map(value=>value.toString(16).padStart(2,"0"))
    .join("");
}

async function writeFile(path,content,expectedSha) {
  if(!requireWriter()) {
    throw new Error("Nemáš oprávnění k zápisu.");
  }

  const current=await apiGet(path,REPO_NAME,false);

  if((current?.sha||null)!==(expectedSha||null)) {
    if(current?.sha===await gitBlobSha(content)) {
      return current.sha;
    }

    throw new Error(`Soubor ${path} byl mezitím změněn.\nObnov data a opakuj akci.`);
  }

  const body={
    message:`Aktualizace ${path}`,
    content:encodeContent(content),
    branch:profile().branch||"main"
  };

  if(current?.sha) {
    body.sha=current.sha;
  }

  const r=await fetch(apiUrl(path),{
    method:"PUT",
    headers:apiHeaders(),
    body:JSON.stringify(body)
  });

  const j=await r.json();

  if(!r.ok) {
    throw new Error(j.message||`Zápis ${path} selhal (${r.status}).`);
  }

  return j.content?.sha||null;
}

function enqueueCommit(action) {
  const result=commitQueue.then(action,action);
  commitQueue=result.catch(()=>{});
  return result;
}

function commitAll(newParts,newHistory,applyState=true) {
  manualCommitCount++;
  return enqueueCommit(()=>commitAllNow(newParts,newHistory,applyState))
    .finally(()=>manualCommitCount--);
}

async function commitAllNow(newParts,newHistory,applyState=true) {
  if(!requireWriter()) {
    throw new Error("Nemáš oprávnění k zápisu.");
  }

  setState("Ukládám na GitHub…");

  const dataSha=await writeFile(
    "data.json",
    JSON.stringify({parts:newParts},null,2),
    fileState.data
  );

  fileState.data=dataSha;

  try {
    const historySha=await writeFile(
      "history.json",
      JSON.stringify({items:newHistory},null,2),
      fileState.history
    );

    fileState.history=historySha;

  } catch(e) {
    if(applyState) {
      await loadAll();
      throw new Error(
        `Sklad byl uložen, ale historii se nepodařilo uložit: ${e.message}`
      );
    }

    throw new Error(
      `Sklad byl uložen, ale historie čeká na uložení: ${e.message}`
    );
  }

  if(applyState) {
    parts=newParts;
    historyItems=newHistory;
  }

  if(applyState) {
    setState(`GitHub · ${roleLabel(currentRole)}`);
    applyPermissions();
    render();
    updateUserSettings();
  }
}

function queueMovementSave() {
  movementSavePending=true;

  if(movementSaveRunning) {
    setState("Ukládám · další pohyby čekají…");
    return;
  }

  void flushMovementSaves();
}

async function flushMovementSaves() {
  if(movementSaveRunning||!movementSavePending) return;

  movementSaveRunning=true;

  try {
    while(movementSavePending) {
      movementSavePending=false;
      setState("Ukládám pohyb na GitHub…");
      await enqueueCommit(()=>{
        const partsSnapshot=parts.map(p=>({
          ...p,
          locations:(p.locations||[]).map(l=>({...l}))
        }));
        const historySnapshot=historyItems.map(h=>({...h}));
        return commitAllNow(partsSnapshot,historySnapshot,false);
      });
    }

  } catch(error) {
    movementSavePending=true;
    setState("Uložení selhalo");
    toast(`Pohyb se nepodařilo plně uložit na GitHub. ${error.message}`);

  } finally {
    movementSaveRunning=false;
  }

  if(!movementSavePending) {
    setState(`GitHub · ${roleLabel(currentRole)}`);
  }
}

function queueWishlistSave() {
  wishlistSavePending=true;
  if(wishlistSaveRunning) return;
  void flushWishlistSaves();
}

async function flushWishlistSaves() {
  if(wishlistSaveRunning||!wishlistSavePending) return;

  wishlistSaveRunning=true;
  try {
    while(wishlistSavePending) {
      wishlistSavePending=false;
      await enqueueCommit(saveWishlistNow);
    }
  } catch(error) {
    wishlistSavePending=false;
    toast(`Požadavek je v tomto zařízení, ale nepodařilo se ho uložit do sdíleného wishlistu. ${error.message}`);
  } finally {
    wishlistSaveRunning=false;
  }

  if(wishlistSavePending) void flushWishlistSaves();
}

async function saveWishlistNow() {
  if(!hasActiveAccess()) {
    throw new Error("Uživatel už nemá aktivní přístup.");
  }

  for(let attempt=0;attempt<3;attempt++) {
    const current=await readJson("wishlist.json",{items:[]});
    const sharedItems=Array.isArray(current.value.items)
      ? current.value.items
      : [];

    const deletedSnapshot=new Set(wishlistDeletedPartIds);
    const merged=[];
    const knownEvents=new Set();
    [...sharedItems.filter(item=>!deletedSnapshot.has(item.partId)),...wishlistItems]
      .forEach(item=>{
        if(deletedSnapshot.has(item.partId)) return;
        const key=wishlistEventKey(item);
        if(knownEvents.has(key)) return;
        merged.push(item);
        knownEvents.add(key);
    });

    const body={
      message:"Přidání požadavku do wishlistu",
      content:encodeContent(JSON.stringify({items:merged},null,2)),
      branch:profile().branch||"main"
    };

    if(current.sha) body.sha=current.sha;

    const response=await fetch(apiUrl("wishlist.json",REPO_NAME),{
      method:"PUT",
      headers:apiHeaders(),
      body:JSON.stringify(body)
    });
    const result=await response.json();

    if(response.status===409) continue;
    if(!response.ok) {
      const reason=response.status===403
        ? "GitHub token tohoto účtu musí mít oprávnění zapisovat soubory v datovém repozitáři."
        : result.message||`GitHub API: ${response.status}`;
      throw new Error(reason);
    }

    fileState.wishlist=result.content?.sha||null;
    deletedSnapshot.forEach(id=>wishlistDeletedPartIds.delete(id));
    wishlistItems=merged;
    renderWishlist();
    return;
  }

  throw new Error("Seznam mezitím upravil jiný uživatel. Zkus požadavek znovu.");
}

async function saveMovementRequestsNow(change,actorRole) {
  if(!hasActiveAccess()) throw new Error("Uživatel už nemá aktivní přístup.");
  if(actorRole==="supervisor"&&!isSupervisor()) throw new Error("Pouze Supervisor může zadat požadavek.");
  if(actorRole==="reviewer"&&!canReviewMovementRequests()) throw new Error("Nemáš oprávnění vyřídit požadavek.");

  for(let attempt=0;attempt<4;attempt++) {
    const current=await readJson("movement-requests.json",{items:[]});
    const items=Array.isArray(current.value.items)?current.value.items:[];
    const next=change(items);
    const body={
      message:"Aktualizace požadavků na skladový pohyb",
      content:encodeContent(JSON.stringify({items:next},null,2)),
      branch:profile().branch||"main"
    };
    if(current.sha) body.sha=current.sha;

    const response=await fetch(apiUrl("movement-requests.json",REPO_NAME),{
      method:"PUT",
      headers:apiHeaders(),
      body:JSON.stringify(body)
    });
    const result=await response.json();
    if(response.status===409||response.status===422) continue;
    if(!response.ok) {
      const reason=response.status===403
        ? "GitHub token musí mít povolený zápis do datového repozitáře."
        : result.message||`GitHub API: ${response.status}`;
      throw new Error(reason);
    }
    movementRequests=next;
    movementRequestsRevision++;
    fileState.movementRequests=result.content?.sha||null;
    updateNotificationBadge();
    return next;
  }
  throw new Error("Seznam požadavků mezitím změnil někdo další. Obnov stránku a zkus to znovu.");
}

async function savePushSubscriptionRecord(subscription,remove=false) {
  if(!canReviewMovementRequests()||!currentUserTokenHash) {
    throw new Error("Notifikace může nastavit pouze aktivní Admin nebo Write.");
  }

  for(let attempt=0;attempt<4;attempt++) {
    const current=await readJson("push-subscriptions.json",{subscriptions:[]});
    const items=Array.isArray(current.value.subscriptions)
      ? current.value.subscriptions
      : [];
    const next=items.filter(item=>
      !(item.tokenHash===currentUserTokenHash&&item.endpoint===subscription.endpoint)
    );

    if(!remove) {
      next.push({
        ...subscription,
        tokenHash:currentUserTokenHash,
        role:currentRole,
        updatedAt:new Date().toISOString()
      });
    }

    const body={
      message:remove?"Odebrání zařízení z push notifikací":"Registrace zařízení pro push notifikace",
      content:encodeContent(JSON.stringify({subscriptions:next},null,2)),
      branch:profile().branch||"main"
    };
    if(current.sha) body.sha=current.sha;

    const response=await fetch(apiUrl("push-subscriptions.json",REPO_NAME),{
      method:"PUT",
      headers:apiHeaders(),
      body:JSON.stringify(body)
    });
    const result=await response.json();

    if(response.status===409||response.status===422) continue;
    if(!response.ok) {
      const reason=response.status===403
        ? "Přístupový token musí mít v datovém repozitáři oprávnění Contents: Read and write."
        : result.message||`GitHub API: ${response.status}`;
      throw new Error(reason);
    }
    pushSubscriptionItems=next;
    fileState.pushSubscriptions=result.content?.sha||null;
    return;
  }

  throw new Error("Seznam zařízení mezitím změnil jiný uživatel. Zkus to znovu.");
}

function saveMovementRequest(request) {
  return enqueueCommit(()=>saveMovementRequestsNow(items=>[
    ...items.filter(item=>item.id!==request.id),request
  ],"supervisor"));
}

function removeMovementRequest(requestId) {
  return enqueueCommit(()=>saveMovementRequestsNow(items=>
    items.filter(item=>item.id!==requestId),"reviewer"));
}

async function uploadImage(file,id) {
  if(!requireWriter()) {
    throw new Error("Nemáš oprávnění k zápisu.");
  }

  const optimized=await optimizeImage(file);
  return enqueueCommit(async()=>{
    const path=`images/${id}.jpg`;
    const current=await apiGet(path,REPO_NAME,false);

    const body={
      message:`Nahrání obrázku ${id}`,
      content:optimized,
      branch:profile().branch||"main"
    };

    if(current?.sha) {
      body.sha=current.sha;
    }

    const r=await fetch(apiUrl(path),{
      method:"PUT",
      headers:apiHeaders(),
      body:JSON.stringify(body)
    });

    const j=await r.json();

    if(!r.ok) {
      throw new Error(j.message||"Obrázek se nepodařilo nahrát.");
    }

    return path;
  });
}


// =========================================================
// OPRÁVNĚNÍ
// =========================================================

function applyPermissions() {
  const writer=!!currentUser&&isWriter();
  const admin=isAdmin();
  const canMove=!!currentUser&&canRequestMovement();
  const canReview=!!currentUser&&canReviewMovementRequests();
  const reader=isReader();
  document.body.classList.toggle("role-reader",reader);

  const userManagementBtn=$("userManagementBtn");
  if(userManagementBtn) {
    userManagementBtn.classList.toggle("hidden",!admin);
  }

  const notificationsBtn=$("notificationsBtn");
  if(notificationsBtn) notificationsBtn.classList.toggle("hidden",!canReview);
  document.querySelectorAll('.nav-btn[data-view="history"],.nav-btn[data-view="orders"]').forEach(button=>{
    button.classList.toggle("hidden",reader);
  });
  [$("statQty")?.closest(".stat-card"),$("statLow")?.closest(".stat-card")].forEach(card=>{
    if(card) card.classList.toggle("hidden",reader);
  });
  $("stockFilter")?.classList.toggle("hidden",reader);

  const listUsersBtn=$("listUsersBtn");
  if(listUsersBtn) {
    listUsersBtn.classList.toggle("hidden",!admin);
    listUsersBtn.disabled=!admin;
  }

  const addUserBtn=$("addUserBtn");
  if(addUserBtn) {
    addUserBtn.classList.toggle("hidden",!admin);
  }

  updateUserSettings();

  ["newPartBtn","detailEdit","partSaveButton","addSupplier"].forEach(id=>{
    const el=$(id);
    if(el) {
      el.classList.toggle("hidden",!writer);
      el.disabled=!writer;
    }
  });

  ["detailStockIn","detailStockOut"].forEach(id=>{
    const el=$(id);
    if(el) {
      el.classList.toggle("hidden",!canMove);
      el.disabled=!canMove;
    }
  });

  ["in","out"].forEach(mode=>{
    const submit=movementElement("submit",mode);

    if(submit) {
      submit.classList.toggle("hidden",!canMove);
      submit.disabled=!canMove;
      submit.classList.toggle("permission-disabled",!canMove);
    }
  });

  document.querySelectorAll(
    "#partForm input,#partForm textarea,#partForm select"
  ).forEach(el=>{
    if(el.id!=="partId"&&el.id!=="partInternalId") {
      el.disabled=!writer;
    }
  });

  document.querySelectorAll("#suppliers .supplier-remove").forEach(b=>{
    b.disabled=!writer;
  });

  updateNotificationBadge();
}


