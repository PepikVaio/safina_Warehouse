// UKLÁDÁNÍ SOUBORŮ
// =========================================================

let movementSavePending=false;
let movementSaveRunning=false;
let orderSavePending=false;
let orderSaveRunning=false;
let orderSaveTimer=null;
let orderSaveVersion=0;
let orderDeletedIds=new Set();
let orderDeletedLegacyKeys=new Set();
let commitQueue=Promise.resolve();
let manualCommitCount=0;

function legacyOrderDeleteKey(item) {
  return JSON.stringify([
    String(item?.partId||""),String(item?.at||""),String(item?.user||""),
    String(item?.naq||""),String(item?.nao||""),String(item?.supplier||""),String(item?.qty??"")
  ]);
}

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
  if(!requireWriter()) throw new Error("Zápis do skladu není dostupný pro tento účet.");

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
  const run=()=>action();
  const result=commitQueue.then(run,run);
  commitQueue=result.catch(()=>{});
  return result;
}

function commitAll(newParts,newHistory,applyState=true) {
  manualCommitCount++;
  return enqueueCommit(()=>commitAllNow(newParts,newHistory,applyState))
    .finally(()=>manualCommitCount--);
}

async function commitAllNow(newParts,newHistory,applyState=true) {
  if(!requireWriter()) throw new Error("Zápis do skladu není dostupný pro tento účet.");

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

async function saveWishlistNow() {
  if(!hasActiveAccess()) throw new Error("Uživatel už nemá aktivní přístup.");

  for(let attempt=0;attempt<3;attempt++) {
    const current=await readJson("wishlist.json",{items:[]});
    const sharedItems=Array.isArray(current.value.items)
      ? current.value.items
      : [];

    const deletedSnapshot=new Set(wishlistDeletedPartIds);
    const deletedEventsSnapshot=new Set(wishlistDeletedEventKeys);
    const merged=[];
    const knownEvents=new Set();
    [...sharedItems.filter(item=>
      !deletedSnapshot.has(item.partId)&&!deletedEventsSnapshot.has(wishlistEventKey(item))
    ),...wishlistItems.filter(item=>!deletedEventsSnapshot.has(wishlistEventKey(item)))]
      .forEach(item=>{
        if(deletedSnapshot.has(item.partId)||deletedEventsSnapshot.has(wishlistEventKey(item))) return;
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
    deletedEventsSnapshot.forEach(key=>wishlistDeletedEventKeys.delete(key));
    wishlistItems=merged;
    renderWishlist();
    return;
  }

  throw new Error("Seznam mezitím upravil jiný uživatel. Zkus požadavek znovu.");
}

function queueOrderSave() {
  orderSaveVersion++;
  orderSavePending=true;
  if(orderSaveTimer) clearTimeout(orderSaveTimer);
  if(orderSaveRunning) return;
  orderSaveTimer=setTimeout(()=>{
    orderSaveTimer=null;
    void flushOrderSaves();
  },350);
}

async function flushOrderSaves() {
  if(orderSaveRunning||!orderSavePending) return;
  if(orderSaveTimer) {
    clearTimeout(orderSaveTimer);
    orderSaveTimer=null;
  }
  orderSaveRunning=true;

  try {
    while(orderSavePending) {
      orderSavePending=false;
      try {
        await enqueueCommit(saveOrdersNow);
      } catch(error) {
        // A newer change made during the failed request gets its own fresh save.
        if(orderSavePending) continue;
        throw error;
      }
    }
  } catch(error) {
    orderSavePending=false;
    toast(`Položku se nepodařilo uložit do objednávek. ${error.message}`);
  } finally {
    orderSaveRunning=false;
  }

  if(orderSavePending) void flushOrderSaves();
}

async function saveOrdersNow(transformItem=null) {
  if(!hasActiveAccess()) throw new Error("Uživatel už nemá aktivní přístup.");
  const versionAtStart=orderSaveVersion;

  for(let attempt=0;attempt<3;attempt++) {
    const current=await readJson("orders.json",{items:[]});
    const sharedItems=Array.isArray(current.value.items)?current.value.items:[];
    const deletedSnapshot=new Set(orderDeletedIds);
    const deletedLegacySnapshot=new Set(orderDeletedLegacyKeys);
    const isDeleted=item=>item.id
      ?deletedSnapshot.has(item.id)
      :deletedLegacySnapshot.has(legacyOrderDeleteKey(item));
    const mergedById=new Map();
    [...sharedItems.filter(item=>!isDeleted(item)),...orderItems.filter(item=>!isDeleted(item))].forEach((item,index)=>{
      const key=item.id?`id:${item.id}`:`legacy:${JSON.stringify([item.partId,item.at,item.user,index])}`;
      // Local edits to an existing order must replace its older GitHub copy.
      mergedById.set(key,transformItem?transformItem(item):item);
    });
    const merged=[...mergedById.values()];
    if(deletedSnapshot.size===0&&deletedLegacySnapshot.size===0&&JSON.stringify(merged)===JSON.stringify(sharedItems)) {
      if(orderSaveVersion===versionAtStart) orderItems=merged;
      fileState.orders=current.sha;
      return false;
    }

    const body={
      message:"Aktualizace seznamu objednávek",
      content:encodeContent(JSON.stringify({items:merged},null,2)),
      branch:profile().branch||"main"
    };

    if(current.sha) body.sha=current.sha;

    const response=await fetch(apiUrl("orders.json",REPO_NAME),{
      method:"PUT",
      headers:apiHeaders(),
      body:JSON.stringify(body)
    });
    const result=await response.json();

    const conflict=response.status===409||(
      response.status===422&&/sha|conflict|changed|already exists/i.test(String(result.message||""))
    );
    if(conflict) {
      await new Promise(resolve=>setTimeout(resolve,150*(attempt+1)));
      continue;
    }
    if(!response.ok) {
      const reason=response.status===403
        ? "GitHub token tohoto účtu musí mít oprávnění zapisovat soubory v datovém repozitáři."
        : result.message||`GitHub API: ${response.status}`;
      throw new Error(reason);
    }

    fileState.orders=result.content?.sha||null;
    if(orderSaveVersion===versionAtStart) orderItems=merged;
    deletedSnapshot.forEach(id=>orderDeletedIds.delete(id));
    deletedLegacySnapshot.forEach(key=>orderDeletedLegacyKeys.delete(key));
    return true;
  }

  throw new Error("Seznam mezitím upravil jiný uživatel. Zkus akci znovu.");
}

function orderItemFromRequest(request,approvedBy="") {
  const item={
    id:request.id,
    at:request.requestedAt||request.at||new Date().toISOString(),
    user:request.requestedBy||request.user||"Neznámý uživatel",
    partId:request.partId,
    partName:request.partName,
    partNumber:request.partNumber||"",
    supplier:request.supplier||"",
    suppliers:Array.isArray(request.suppliers)?request.suppliers:[],
    partNote:request.partNote||"",
    internalCard:request.internalCard||"",
    price:request.price||"",
    currency:request.currency||"",
    expectedAt:request.expectedAt||"",
    received:Boolean(request.received),
    deliveredAt:request.deliveredAt||"",
    note:request.note||""
  };
  if(approvedBy) {
    item.approvedBy=approvedBy;
    item.approvedAt=new Date().toISOString();
  }
  return item;
}

function syncNotificationCollections(items,sha=fileState.notifications) {
  notificationItems=Array.isArray(items)?items:[];
  movementRequests=notificationItems
    .filter(isMovementNotification)
    .map(item=>item.kind?item:{...item,kind:"movement"});
  wishlistNotifications=notificationItems.filter(item=>item.kind==="wishlist");
  movementRequestsRevision++;
  fileState.notifications=sha||null;
  updateNotificationBadge();
}

async function readNotificationFile() {
  const current=await readJson("notifications.json",{items:[]});
  return {
    ...current,
    value:{items:Array.isArray(current.value.items)?current.value.items:[]}
  };
}

async function saveNotificationItemsNow(change,message="Aktualizace oznámení") {
  if(!hasActiveAccess()) throw new Error("Uživatel už nemá aktivní přístup.");

  for(let attempt=0;attempt<5;attempt++) {
    const current=await readNotificationFile();
    const items=Array.isArray(current.value.items)?current.value.items:[];
    const next=change(items);
    if(JSON.stringify(next)===JSON.stringify(items)) {
      syncNotificationCollections(items,current.sha);
      return next;
    }
    const body={
      message,
      content:encodeContent(JSON.stringify({items:next},null,2)),
      branch:profile().branch||"main"
    };
    if(current.sha) body.sha=current.sha;

    const response=await fetch(apiUrl("notifications.json",REPO_NAME),{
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
    syncNotificationCollections(next,result.content?.sha||null);
    return next;
  }
  throw new Error("Soubor oznámení mezitím změnil někdo další. Obnov stránku a zkus to znovu.");
}

async function saveMovementRequestsNow(change,actorRole) {
  if(!hasActiveAccess()) throw new Error("Uživatel už nemá aktivní přístup.");
  if(actorRole==="supervisor"&&currentRole!=="supervisor") throw new Error("Neplatný původ požadavku.");
  if(actorRole==="reviewer"&&!canReviewMovementRequests()) throw new Error("Uživatel nemůže tento požadavek vyřídit.");

  return saveNotificationItemsNow(items=>{
    const other=items.filter(item=>!isMovementNotification(item));
    const current=items.filter(isMovementNotification).map(item=>item.kind?item:{...item,kind:"movement"});
    const next=change(current).map(item=>({...item,kind:item.kind||"movement"}));
    return [...other,...next];
  },"Aktualizace oznámení o pohybu");
}

function saveWishlistNotification(notification) {
  return saveNotificationItemsNow(items=>[
    ...items.filter(item=>item.id!==notification.id),
    notification
  ],"Nový požadavek ve Wishlistu");
}

function removeWishlistNotificationsForItems(itemsToRemove) {
  const ids=new Set((itemsToRemove||[]).map(item=>String(item.id||"")));
  if(!ids.size) return Promise.resolve();
  return saveNotificationItemsNow(items=>items.filter(item=>
    item.kind!=="wishlist"||!ids.has(String(item.wishlistItemId||""))
  ),"Vyřízení oznámení Wishlistu");
}

async function saveSupervisorStockChanges(requests) {
  if(!hasActiveAccess()||currentRole!=="supervisor") {
    throw new Error("Přímý zápis pohybu je dostupný pouze supervisorovi.");
  }
  if(!Array.isArray(requests)||!requests.length) return;

  for(let attempt=0;attempt<5;attempt++) {
    const current=await readJson("data.json",{parts:[]});
    const nextParts=(Array.isArray(current.value.parts)?current.value.parts:[]).map(part=>({
      ...part,
      locations:(part.locations||[]).map(location=>({...location}))
    }));

    for(const request of requests) {
      const part=nextParts.find(item=>String(item.id)===String(request.partId));
      if(!part) throw new Error(`Karta ${request.partId} už ve skladu není.`);
      const rack=String(request.location?.rack||"");
      const box=String(request.location?.box||"");
      let location=part.locations.find(item=>
        String(item.rack||"").toLocaleLowerCase("cs-CZ")===rack.toLocaleLowerCase("cs-CZ")&&
        String(item.box||"").toLocaleLowerCase("cs-CZ")===box.toLocaleLowerCase("cs-CZ")
      );
      if(!location&&request.type==="in") {
        location={rack,box,qty:0,unit:request.unit||partUnit(part),stockedAt:""};
        part.locations.push(location);
      }
      if(!location) throw new Error(`Umístění ${formatLocation({rack,box})} už ve skladu není.`);
      const qty=Number(request.qty)||0;
      if(!Number.isInteger(qty)||qty<1) throw new Error("Požadavek obsahuje neplatné množství.");
      if(request.type==="out"&&Number(location.qty||0)<qty) {
        throw new Error(`Na umístění ${formatLocation(location)} už není dost kusů pro výdej ${part.name}.`);
      }
      location.qty=Number(location.qty||0)+(request.type==="in"?qty:-qty);
      location.unit=request.unit||location.unit||partUnit(part);
      if(request.type==="in") location.stockedAt=today();
    }

    const body={
      message:"Přímý skladový pohyb supervisora",
      content:encodeContent(JSON.stringify({parts:nextParts},null,2)),
      branch:profile().branch||"main"
    };
    if(current.sha) body.sha=current.sha;
    const response=await fetch(apiUrl("data.json",REPO_NAME),{
      method:"PUT",
      headers:apiHeaders(),
      body:JSON.stringify(body)
    });
    const result=await response.json();
    if(response.status===409||response.status===422) continue;
    if(!response.ok) {
      const reason=response.status===403
        ? "GitHub token tohoto účtu musí mít oprávnění zapisovat do skladu."
        : result.message||`GitHub API: ${response.status}`;
      throw new Error(reason);
    }
    parts=nextParts;
    fileState.data=result.content?.sha||null;
    render();
    updateUserSettings();
    return;
  }
  throw new Error("Sklad mezitím změnil někdo další. Obnov data a pohyb zopakuj.");
}

async function savePushSubscriptionRecord(subscription,remove=false) {
  if(!hasPermission("managePushNotifications")||!currentUserTokenHash) {
    throw new Error("Uživatel nemůže měnit nastavení oznámení.");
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
  if(!requirePermission("editParts")) throw new Error("Změna karty není dostupná pro tento účet.");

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
  if(hasActiveAccess()) document.body.dataset.role=currentRole;
  else delete document.body.dataset.role;

  const ordersDeliveryFilter=$("ordersDeliveryFilter");
  const filterRole=hasActiveAccess()?currentRole:"read";
  if(ordersDeliveryFilter&&ordersDeliveryFilter.dataset.defaultRole!==filterRole) {
    const defaultValue=hasRoleAtLeast("supervisor")
      ?ordersDeliveryFilter.dataset.defaultSupervisor
      :ordersDeliveryFilter.dataset.defaultLower;
    if(defaultValue&&[...ordersDeliveryFilter.options].some(option=>option.value===defaultValue)) {
      [...ordersDeliveryFilter.options].forEach(option=>{
        option.defaultSelected=option.value===defaultValue;
      });
      ordersDeliveryFilter.value=defaultValue;
      ordersDeliveryFilter.dataset.filterAppliedValue=defaultValue;
    }
    ordersDeliveryFilter.dataset.defaultRole=filterRole;
  }

  const activeView=document.querySelector(".mobile-bottom-nav .nav-btn.active[data-view]")?.dataset.view||"stock";
  if(typeof moveMobileNavIndicator==="function") moveMobileNavIndicator(activeView);

  updateUserSettings();

  updateNotificationBadge();
}


