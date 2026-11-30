function movementElement(name, mode=movementMode) {
  const prefix = mode === "in" ? "receipt" : "issue";

  const suffix = {
    dialog: "Dialog",
    form: "Form",
    part: "Part",
    location: "Location",
    newLocationFields: "NewLocationFields",
    rack: "NewRack",
    box: "NewBox",
    qty: "Qty",
    qtyLabel: "QtyLabel",
    error: "Error",
    cancel: "Cancel",
    submit: "Submit"
  };

  const ending = suffix[name];
  return ending ? $(`${prefix}${ending}`) : null;
}

// PŘÍJEM A VÝDEJ – UMÍSTĚNÍ
// =========================================================

function updateMovementLocations(mode=movementMode) {
  const partSelect=movementElement("part",mode);
  const locationSelect=movementElement("location",mode);
  const newFields=movementElement("newLocationFields",mode);

  const p=parts.find(x=>x.id===partSelect.value);

  const qtyLabel=movementElement("qtyLabel",mode);
  if(qtyLabel) qtyLabel.textContent=`Množství (${p?partUnit(p):"ks"})`;

  if(newFields) {
    newFields.classList.add("hidden");
  }

  if(!p) {
    locationSelect.innerHTML='<option value="">Nejdříve vyber díl</option>';
    return;
  }

  const availableLocations=(p.locations||[])
    .map((location,index)=>({location,index}))
    .filter(({location})=>mode!=="out"||Number(location.qty)>0);

  if(mode==="out") {
    availableLocations.sort((a,b)=>{
      const dateA=Date.parse(a.location.stockedAt||"")||0;
      const dateB=Date.parse(b.location.stockedAt||"")||0;
      return dateA-dateB||a.index-b.index;
    });
  }

  locationSelect.innerHTML=availableLocations
    .map(({location,index})=>
      `<option value="${index}">${esc(formatLocation(location))} – ${Number(location.qty)||0} ${esc(location.unit||partUnit(p))}</option>`
    )
    .join("");

  if(mode==="in") {
    locationSelect.innerHTML+='<option value="new">＋ Zadat nové umístění</option>';
  }

  if(mode==="out"&&!availableLocations.length) {
    locationSelect.innerHTML='<option value="">Na skladě není žádné množství</option>';
  } else if(!availableLocations.length) {
    locationSelect.value=mode==="in"?"new":"";
  }

  if(mode==="out"&&availableLocations.length) {
    locationSelect.value=String(availableLocations[0].index);
  }

  if(newFields&&locationSelect.value==="new") {
    newFields.classList.remove("hidden");
  }
}


// =========================================================
// PŘÍJEM A VÝDEJ – ULOŽENÍ POHYBU
// =========================================================

async function saveMovement(e,mode=movementMode) {
  e.preventDefault();

  if(!requireMovementAccess()) return;
  if(manualCommitCount>0) {
    toast("Počkej, až se dokončí ukládání změny karty.");
    return;
  }

  const partSelect=movementElement("part",mode);
  const locationSelect=movementElement("location",mode);
  const qtyInput=movementElement("qty",mode);
  const error=movementElement("error",mode);

  const p=parts.find(x=>x.id===partSelect.value);
  const v=locationSelect.value;
  const qty=Number(qtyInput.value);

  error.textContent="";

  if(!p) {
    error.textContent="Vyber náhradní díl.";
    return;
  }

  if(!Number.isInteger(qty)||qty<1) {
    error.textContent="Zadej celé kladné množství.";
    return;
  }

  let loc=null;

  if(v==="new") {
    const rackInput=movementElement("rack",mode);
    const boxInput=movementElement("box",mode);

    const rack=rackInput?.value.trim()||"";
    const box=boxInput?.value.trim()||"";

    if(mode!=="in"||(!rack&&!box)) {
      error.textContent="Vyplň regál nebo vlastní umístění.";
      return;
    }

    let idx=p.locations.findIndex(
      l=>
        String(l.rack||"").toLocaleLowerCase("cs-CZ")===rack.toLocaleLowerCase("cs-CZ")&&
        String(l.box||"").toLocaleLowerCase("cs-CZ")===box.toLocaleLowerCase("cs-CZ")
    );

    if(idx<0) {
      loc={
        rack,
        box,
        qty:0,
        unit:partUnit(p),
        stockedAt:""
      };
      if(!isSupervisor()) {
        p.locations.push(loc);
        idx=p.locations.length-1;
        loc=p.locations[idx];
      }
    }

    if(idx>=0) loc=p.locations[idx];

  } else {
    loc=p.locations[Number(v)];
  }

  if(!loc) {
    error.textContent="Vyber platné umístění.";
    return;
  }

  if(mode==="out"&&loc.qty<qty) {
    error.textContent="Na vybraném místě není dostatečné množství.";
    return;
  }

  if(isSupervisor()) {
    const request={
      id:crypto.randomUUID?.()||`M-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      status:"pending",
      type:mode,
      partId:p.id,
      partName:p.name,
      location:{rack:loc.rack,box:loc.box},
      qty,
      unit:partUnit(p),
      requestedBy:`${currentUser.firstName} ${currentUser.lastName}`,
      requestedAt:new Date().toISOString()
    };
    const submitButton=movementElement("submit",mode);
    try {
      await withButtonLoading(submitButton,"Ukládám…",async()=>{
      await saveMovementRequest(request);
      if(mode==="out") {
        loc.qty=Number(loc.qty||0)-qty;
        historyItems=[...historyItems,{
          requestId:request.id,
          status:"pending",
          at:request.requestedAt,
          user:request.requestedBy,
          type:"out",
          partId:p.id,
          partName:p.name,
          location:formatLocation(loc),
          qty,
          unit:partUnit(p)
        }];
        render();
        updateUserSettings();
        if(!$("historyView")?.classList.contains("hidden")) renderHistory();
      }
      qtyInput.value=1;
      const rackInput=movementElement("rack",mode);
      const boxInput=movementElement("box",mode);
      if(rackInput) rackInput.value="";
      if(boxInput) boxInput.value="";
      movementElement("dialog",mode).close();
      toast("Požadavek byl odeslán ke schválení.");
      });
    } catch(error) {
      movementElement("error",mode).textContent=`Požadavek se nepodařilo uložit: ${error.message}`;
    }
    return;
  }

  loc.qty=Number(loc.qty||0)+(mode==="in"?qty:-qty);

  if(mode==="in") {
    loc.stockedAt=today();
  }

  const user=currentUser
    ? `${currentUser.firstName} ${currentUser.lastName}`
    : "Neznámý uživatel";

  const h={
    at:new Date().toISOString(),
    user,
    type:mode,
    partId:p.id,
    partName:p.name,
    location:formatLocation(loc),
    qty,
    unit:partUnit(p)
  };

  historyItems=[...historyItems,h];

  let removedWishlistRequest=false;
  if(mode==="out"&&wishlistItems.some(item=>item.partId===p.id)) {
    wishlistItems=wishlistItems.filter(item=>item.partId!==p.id);
    wishlistDeletedPartIds.add(p.id);
    renderWishlist();
    removedWishlistRequest=true;
  }

  render();
  updateUserSettings();

  qtyInput.value=1;

  const rackInput=movementElement("rack",mode);
  const boxInput=movementElement("box",mode);

  if(rackInput) rackInput.value="";
  if(boxInput) boxInput.value="";

  movementElement("dialog",mode).close();
  renderWishlist();
  toast(mode==="in"?"Příjem zaznamenán, ukládám na GitHub…":"Výdej zaznamenán, ukládám na GitHub…");
  queueMovementSave();
  if(removedWishlistRequest) queueWishlistSave();
}


// =========================================================
// POHYB Z DETAILU DÍLU
// =========================================================

function openMovementFromDetail(mode) {
  if(!requireMovementAccess()) return;

  const id=currentDetailId;

  $("detailDialog").close();

  selectedPartId=id;
  movementMode=mode;

  const form=movementElement("form",mode);
  form.reset();

  movementElement("part",mode).innerHTML=
    '<option value="">Vyber náhradní díl</option>'+
    parts.map(p=>
      `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.id)})</option>`
    ).join("");

  movementElement("part",mode).value=id;
  movementElement("error",mode).textContent="";

  updateMovementLocations(mode);
  openDialog(movementElement("dialog",mode));
}

async function refreshMovementRequests() {
  if(!canReviewMovementRequests()&&!isSupervisor()) return;
  const revision=movementRequestsRevision;
  const latest=await readJson("movement-requests.json",{items:[]});
  // Ignore an older poll that finished after a successful local save.
  if(revision!==movementRequestsRevision) return movementRequests;
  movementRequests=Array.isArray(latest.value.items)?latest.value.items:[];
  fileState.movementRequests=latest.sha;
  updateNotificationBadge();
  return movementRequests;
}

async function openNotifications() {
  if(!canReviewMovementRequests()) {
    toast("Notifikace jsou dostupné pouze správci a uživateli Write.");
    return;
  }
  const dialog=$("notificationsDialog");
  if(!dialog) {
    toast("Chybí dialog notifikací.");
    return;
  }
  if(!dialog.open) openDialog(dialog);
  const list=$("notificationsList");
  if(list) list.innerHTML='<p class="muted">Načítání požadavků…</p>';
  beginPushNotificationDraft();
  updatePushNotificationButton();
  try {
    await refreshMovementRequests();
    notificationBatchIds=new Set(movementRequests
      .filter(request=>request.status==="pending")
      .map(request=>request.id));
    notificationBatchActive=true;
    renderNotifications();
    return true;
  } catch(error) {
    toast(`Notifikace se nepodařilo načíst: ${error.message}`);
    return false;
  }
}

function discardNotificationChanges() {
  notificationBatchActive=false;
  notificationBatchIds.clear();
  const status=$("notificationsStatus");
  if(status) status.textContent="";
  discardPushNotificationDraft();
}

function cancelNotifications() {
  discardNotificationChanges();
  $("notificationsDialog")?.close();
}

function queueEditedRequestApprovalSave(request) {
  movementRequestApprovalPending.add(request.id);
  setState("Ukládám pohyb na GitHub…");
  void enqueueCommit(async()=>{
    const partsSnapshot=parts.map(part=>({
      ...part,
      locations:(part.locations||[]).map(location=>({...location}))
    }));
    const historySnapshot=historyItems.map(item=>({...item}));
    await commitAllNow(partsSnapshot,historySnapshot,false);
    await saveMovementRequestsNow(items=>items.filter(item=>item.id!==request.id),"reviewer");
    movementRequests=movementRequests.filter(item=>item.id!==request.id);
    movementRequestApprovalPending.delete(request.id);
    updateNotificationBadge();
    renderNotifications();
    setState(`GitHub · ${roleLabel(currentRole)}`);
  }).catch(error=>{
    movementRequestApprovalPending.delete(request.id);
    if(!movementRequests.some(item=>item.id===request.id)) {
      movementRequests.push(request);
    }
    updateNotificationBadge();
    renderNotifications();
    setState("Uložení selhalo");
    toast(`Pohyb se projevil pouze v aplikaci, na GitHub se nepodařilo uložit. ${error.message}`);
  });
}

function approveEditedMovementRequest(requestId,nextParts) {
  if(!canReviewMovementRequests()) throw new Error("Nemáš oprávnění schvalovat pohyby.");
  const request=movementRequests.find(item=>item.id===requestId&&item.status==="pending");
  if(!request) throw new Error("Tento požadavek už není čekající. Obnov notifikace.");

  const updatedParts=nextParts.map(part=>({
    ...part,
    locations:(part.locations||[]).map(location=>({...location}))
  }));
  const nextHistory=historyItems.map(item=>({...item}));
  if(!nextHistory.some(item=>item.requestId===request.id)) {
    const part=updatedParts.find(item=>item.id===request.partId);
    if(!part) throw new Error(`Karta ${request.partId} už ve skladu není.`);
    const appliedIds=Array.isArray(part.appliedMovementRequestIds)
      ?part.appliedMovementRequestIds
      :[];
    const alreadyApplied=appliedIds.includes(request.id);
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
    if(request.type!=="in"&&request.type!=="out") throw new Error("Požadavek obsahuje neznámý typ pohybu.");
    if(!alreadyApplied&&request.type==="out"&&Number(location.qty||0)<qty) {
      throw new Error(`Na umístění ${formatLocation({rack,box})} už není dost kusů pro výdej ${request.partName}.`);
    }
    if(!alreadyApplied) {
      location.qty=Number(location.qty||0)+(request.type==="in"?qty:-qty);
      if(request.type==="in") location.stockedAt=today();
      part.appliedMovementRequestIds=[...appliedIds,request.id];
    }
    nextHistory.push({
      requestId:request.id,
      at:request.requestedAt||new Date().toISOString(),
      requestedAt:request.requestedAt,
      approvedAt:new Date().toISOString(),
      user:request.requestedBy||"Supervisor",
      approvedBy:`${currentUser.firstName} ${currentUser.lastName}`,
      type:request.type,
      partId:part.id,
      partName:part.name,
      location:formatLocation(location),
      qty,
      unit:request.unit||partUnit(part)
    });
  }

  parts=updatedParts;
  historyItems=nextHistory;
  movementRequests=movementRequests.filter(item=>item.id!==request.id);
  render();
  renderWishlist();
  updateUserSettings();
  renderNotifications();
  queueEditedRequestApprovalSave(request);
}

async function saveNotifications() {
  if($("saveNotifications")?.dataset.noChanges==="true") {
    toast("Není co uložit.");
    return;
  }
  if(!canReviewMovementRequests()) {
    toast("Notifikace jsou dostupné pouze správci a uživateli Write.");
    return;
  }
  if(movementRequestApprovalPending.size) {
    toast("Počkej, až se dokončí ukládání již schváleného pohybu.");
    return;
  }

  const button=$("saveNotifications");
  const batchIds=new Set(notificationBatchIds);
  try {
    await withButtonLoading(button,"Ukládám…",async()=>{
      await loadAll();
      const pushChanged=await savePushNotificationDraft();
      const batch=movementRequests.filter(request=>
        request.status==="pending"&&batchIds.has(request.id)
      );
      const approved=batch;
      const nextParts=parts.map(part=>({...part,locations:(part.locations||[]).map(location=>({...location}))}));
      const nextHistory=historyItems.map(item=>({...item}));
      const reviewer=`${currentUser.firstName} ${currentUser.lastName}`;

      for(const request of approved) {
        if(nextHistory.some(item=>item.requestId===request.id)) continue;
        const part=nextParts.find(item=>item.id===request.partId);
        if(!part) throw new Error(`Karta ${request.partId} už ve skladu není.`);
        const appliedIds=Array.isArray(part.appliedMovementRequestIds)?part.appliedMovementRequestIds:[];
        const alreadyApplied=appliedIds.includes(request.id);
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
        if(request.type!=="in"&&request.type!=="out") throw new Error("Požadavek obsahuje neznámý typ pohybu.");
        if(!alreadyApplied&&request.type==="out"&&Number(location.qty||0)<qty) {
          throw new Error(`Na umístění ${formatLocation({rack,box})} už není dost kusů pro výdej ${request.partName}.`);
        }
        if(!alreadyApplied) {
          location.qty=Number(location.qty||0)+(request.type==="in"?qty:-qty);
          if(request.type==="in") location.stockedAt=today();
          part.appliedMovementRequestIds=[...appliedIds,request.id];
        }
        nextHistory.push({
          requestId:request.id,
          at:request.requestedAt||new Date().toISOString(),
          requestedAt:request.requestedAt,
          approvedAt:new Date().toISOString(),
          user:request.requestedBy||"Supervisor",
          approvedBy:reviewer,
          type:request.type,
          partId:part.id,
          partName:part.name,
          location:formatLocation(location),
          qty,
          unit:request.unit||partUnit(part)
        });
      }

      const historyChanged=nextHistory.length!==historyItems.length;
      if(historyChanged) await commitAll(nextParts,nextHistory,true);

      const handledIds=new Set(batch.map(request=>request.id));
      if(handledIds.size) {
        await saveMovementRequestsNow(items=>items.filter(item=>!handledIds.has(item.id)),"reviewer");
      }

      await refreshMovementRequests();
      notificationBatchActive=false;
      notificationBatchIds.clear();
      renderNotifications();
      $("notificationsDialog")?.close();
      toast(pushChanged&&approved.length===0
        ?"Nastavení oznámení uloženo."
        :`Uloženo a schváleno: ${approved.length} pohybů.`);
    });
  } catch(error) {
    const status=$("notificationsStatus");
    if(status) status.textContent=`Uložení se nezdařilo: ${error.message}`;
    toast(`Notifikace se nepodařilo uložit: ${error.message}`);
  }
}

function startNotificationPolling() {
  if(notificationPollTimer) clearInterval(notificationPollTimer);
  notificationPollTimer=null;
  if(!canReviewMovementRequests()&&!isSupervisor()) return;
  notificationPollTimer=setInterval(async()=>{
    try {
      const ownName=`${currentUser.firstName} ${currentUser.lastName}`;
      const oldOwnIds=isSupervisor()
        ? new Set(movementRequests.filter(request=>request.status==="pending"&&request.requestedBy===ownName).map(request=>request.id))
        : new Set();
      await refreshMovementRequests();
      if(isSupervisor()&&[...oldOwnIds].some(id=>!movementRequests.some(request=>request.id===id))) {
        await loadAll();
        return;
      }
      if($("notificationsDialog")?.open) renderNotifications();
      if(!$("historyView")?.classList.contains("hidden")) renderHistory();
    } catch(error) {
      console.warn("Aktualizaci notifikací se nepodařilo načíst.",error);
    }
  },30000);
}

async function reviewMovementRequest(requestId,action) {
  if(!canReviewMovementRequests()) {
    toast("Notifikace jsou dostupné pouze správci a uživateli Write.");
    return;
  }
  const request=movementRequests.find(item=>item.id===requestId&&item.status==="pending");
  if(!request) {
    await refreshMovementRequests();
    renderNotifications();
    toast("Požadavek už byl vyřízen jiným uživatelem.");
    return;
  }
  if(action==="approve") {
    const nextParts=parts.map(part=>({...part,locations:(part.locations||[]).map(location=>({...location}))}));
    const nextHistory=historyItems.map(item=>({...item}));
    if(!nextHistory.some(item=>item.requestId===request.id)) {
      const part=nextParts.find(item=>item.id===request.partId);
      if(!part) throw new Error(`Karta ${request.partId} už ve skladu není.`);
      const appliedIds=Array.isArray(part.appliedMovementRequestIds)
        ? part.appliedMovementRequestIds
        : [];
      const alreadyApplied=appliedIds.includes(request.id);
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
      if(!alreadyApplied&&request.type==="out"&&Number(location.qty||0)<qty) {
        throw new Error("Na tomto místě už není dost kusů pro schválení výdeje.");
      }
      if(!alreadyApplied) {
        location.qty=Number(location.qty||0)+(request.type==="in"?qty:-qty);
        if(request.type==="in") location.stockedAt=today();
        part.appliedMovementRequestIds=[...appliedIds,request.id];
      }
      nextHistory.push({
        requestId:request.id,
        at:request.requestedAt||new Date().toISOString(),
        requestedAt:request.requestedAt,
        approvedAt:new Date().toISOString(),
        user:request.requestedBy||"Supervisor",
        approvedBy:`${currentUser.firstName} ${currentUser.lastName}`,
        type:request.type,
        partId:part.id,
        partName:part.name,
        location:formatLocation(location),
        qty,
        unit:request.unit||partUnit(part)
      });
      await commitAll(nextParts,nextHistory,true);
    }
  } else if(action!=="reject") {
    throw new Error("Neznámá akce požadavku.");
  }

  await removeMovementRequest(request.id);
  await refreshMovementRequests();
  renderNotifications();
  if(!$("historyView")?.classList.contains("hidden")) renderHistory();
  toast(action==="approve"?"Pohyb byl schválen a uložen do skladu.":"Požadavek byl zamítnut.");
}


