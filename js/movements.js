function movementElement(name, mode=movementMode) {
  const ids={
    dialog:"movementDialog",
    form:"movementForm",
    part:"movementPart",
    partId:"movementPartId",
    location:"movementLocation",
    qty:"movementQty",
    unit:"movementUnit",
    error:"movementError",
    cancel:"movementCancel",
    submit:"movementSubmit"
  };
  return ids[name]?$(ids[name]):null;
}

let movementReturnToScanner=false;
let movementSource="";
let movementOrderRef="";

async function saveApprovedMovementWishlist(requests) {
  const partIds=new Map();
  requests
    .filter(request=>request.type==="out"&&request.source==="wishlist")
    .forEach(request=>partIds.set(String(request.partId),request.partId));
  if(!partIds.size) return;

  partIds.forEach(partId=>wishlistDeletedPartIds.add(partId));
  wishlistItems=wishlistItems.filter(item=>!partIds.has(String(item.partId)));
  renderWishlist();
  await saveWishlistNow();
}

function resumeScannerAfterMovement(message) {
  const shouldReturn=movementReturnToScanner;
  movementReturnToScanner=false;
  if(shouldReturn) void openQrScanner(message);
}

function updateReceiptLocationRemoveButtons() {
  const rows=[...($("movementLocationFields")?.children||[])];
  rows.forEach(row=>{
    const button=row.querySelector(".part-location-remove");
    if(!button) return;
    const hideButton=rows.length<=1;
    button.classList.toggle("hidden",hideButton);
    row.querySelector("[data-location-place]")?.classList.toggle("has-hidden-remove",hideButton);
    button.disabled=hideButton;
    button.tabIndex=hideButton?-1:0;
  });
}

function mountReceiptNewLocationSection() {
  const host=$("movementNewLocationSectionHost");
  if(!host||host.firstElementChild) return;

  const sectionTemplate=$(host.dataset.sectionTemplate);
  const section=sectionTemplate?.content?.firstElementChild?.cloneNode(true);
  if(!section) throw new Error("Chybí šablona nového umístění.");
  section.querySelector("[data-location-section-title]").textContent="Nové umístění";
  const list=section.querySelector("[data-location-list]");
  list.id="movementLocationFields";
  list.classList.add("receipt-location-fields");
  const addButton=section.querySelector("[data-add-location]");
  addButton.id="movementAddLocation";
  addButton.addEventListener("click",addReceiptLocationRow);
  host.append(section);
  addReceiptLocationRow();
}

function wireReceiptLocationRemoveButton(row) {
  const button=row?.querySelector(".part-location-remove");
  if(!button) return;
  button.onclick=()=>{
    row.remove();
    updateReceiptLocationRemoveButtons();
  };
}

function addReceiptLocationRow() {
  const host=$("movementLocationFields");
  const row=clonePartLocationRow(host);
  if(!host||!row) return;

  const qtyInput=row.querySelector("[data-location-qty]");
  const unitInput=row.querySelector("[data-location-unit]");
  const rackInput=row.querySelector("[data-location-rack]");
  const boxInput=row.querySelector("[data-location-box]");

  qtyInput.min="1";
  qtyInput.step="1";
  qtyInput.required=true;
  unitInput.required=true;
  const selectedPart=parts.find(part=>part.id===movementElement("part","in").value);
  populatePartUnitSelect(unitInput,selectedPart?partUnit(selectedPart):"");
  row.querySelector("[data-location-place-label]")?.classList.add("hidden");

  rackInput.required=false;
  boxInput.required=true;

  wireReceiptLocationRemoveButton(row);
  row.classList.add("receipt-location-row");
  host.append(row);
  updateReceiptLocationRemoveButtons();
}

// PŘÍJEM A VÝDEJ – UMÍSTĚNÍ
// =========================================================

function updateMovementEntryFields(mode=movementMode) {
  const partSelect=movementElement("part",mode);
  const locationSelect=movementElement("location",mode);
  const p=parts.find(x=>x.id===partSelect?.value);
  const isNewLocation=mode==="in"&&locationSelect?.value==="new";
  const unitInput=movementElement("unit",mode);

  if(mode==="in") {
    const existingHost=$("movementExistingQuantityHost");
    const newLocationHost=$("movementNewLocationSectionHost");
    const hasExistingSelection=!!locationSelect?.value&&locationSelect.value!=="new";

    existingHost?.classList.toggle("hidden",isNewLocation||!hasExistingSelection);
    existingHost?.querySelectorAll("input, select").forEach(input=>{
      input.required=hasExistingSelection;
    });
    if(isNewLocation) {
      newLocationHost?.classList.remove("hidden");
      mountReceiptNewLocationSection();
    } else {
      newLocationHost?.replaceChildren();
      newLocationHost?.classList.add("hidden");
    }
  } else {
    $("movementExistingQuantityHost")?.classList.remove("hidden");
    $("movementExistingQuantityHost")?.querySelectorAll("input, select").forEach(input=>{
      input.required=true;
    });
    $("movementNewLocationSectionHost")?.replaceChildren();
    $("movementNewLocationSectionHost")?.classList.add("hidden");
  }

  if(unitInput&&!isNewLocation) {
    const location=p&&locationSelect?.value!==""
      ?p.locations?.[Number(locationSelect.value)]
      :null;
    populatePartUnitSelect(unitInput,p?(location?.unit||partUnit(p)):"");
  }
}

function updateMovementLocations(mode=movementMode) {
  const partSelect=movementElement("part",mode);
  const locationSelect=movementElement("location",mode);

  const p=parts.find(x=>x.id===partSelect.value);
  const partIdElement=movementElement("partId",mode);
  if(partIdElement) partIdElement.textContent=p?.id||"";

  if(!p) {
    locationSelect.innerHTML='<option value="">Nejdříve vyber díl</option>';
    updateMovementEntryFields(mode);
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

  if(mode==="in") {
    const defaultUnit=partUnit(p);
    $("movementLocationFields")?.querySelectorAll("[data-location-unit]")
      .forEach(select=>populatePartUnitSelect(select,defaultUnit));
  }

  updateMovementEntryFields(mode);
}


// =========================================================
// PŘÍJEM A VÝDEJ – ULOŽENÍ POHYBU
// =========================================================

async function saveMovement(e,mode=movementMode) {
  if(mode==="in") return saveReceiptMovements(e);
  e.preventDefault();

  if(!requireMovementAccess()) return;
  if(manualCommitCount>0) {
    toast("Počkej, až se dokončí ukládání změny karty.");
    return;
  }

  const partSelect=movementElement("part",mode);
  const locationSelect=movementElement("location",mode);
  const qtyInput=movementElement("qty",mode);
  const unitInput=movementElement("unit",mode);
  const error=movementElement("error",mode);

  const p=parts.find(x=>x.id===partSelect.value);
  const v=locationSelect.value;
  const qty=Number(qtyInput.value);

  error.textContent="";

  if(!p) {
    error.textContent="Vyber náhradní díl.";
    return;
  }

  const unit=unitInput?unitInput.value.trim():partUnit(p);
  if(unitInput&&!unit) {
    error.textContent="Vyplň jednotku množství.";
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
        unit,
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

  if(mode==="in"&&unit) loc.unit=unit;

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
      unit,
      ...(movementSource==="wishlist"?{source:"wishlist"}:{}),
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
          unit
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
      resumeScannerAfterMovement("Požadavek odeslán ke schválení. Namiř kameru na další QR kód.");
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
    unit
  };

  historyItems=[...historyItems,h];

  let removedWishlistRequest=false;
  if(mode==="out"&&movementSource==="wishlist"&&wishlistItems.some(item=>String(item.partId)===String(p.id))) {
    wishlistItems=wishlistItems.filter(item=>String(item.partId)!==String(p.id));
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
  resumeScannerAfterMovement(mode==="in"
    ?"Příjem uložen. Namiř kameru na další QR kód."
    :"Výdej uložen. Namiř kameru na další QR kód.");
}

async function saveReceiptMovements(e) {
  e.preventDefault();
  if(!requireMovementAccess()) return;
  if(manualCommitCount>0) {
    toast("Počkej, až se dokončí ukládání změny karty.");
    return;
  }

  const part=parts.find(item=>item.id===movementElement("part","in").value);
  const locationSelect=movementElement("location","in");
  const error=movementElement("error","in");
  const button=movementElement("submit","in");
  const isNewLocation=locationSelect.value==="new";
  const rows=isNewLocation?[...($("movementLocationFields")?.children||[])]:[];
  error.textContent="";

  if(!part) {
    error.textContent="Vyber náhradní díl.";
    return;
  }

  const entries=[];
  if(!isNewLocation) {
    const location=part.locations?.[Number(locationSelect.value)];
    const qty=Number($("movementQty").value);
    const unit=$("movementUnit").value.trim();
    if(!location) {
      error.textContent="Vyber platné umístění.";
      return;
    }
    if(!Number.isInteger(qty)||qty<1) {
      error.textContent="Zadej celé kladné množství.";
      return;
    }
    if(!unit) {
      error.textContent="Vyplň jednotku množství.";
      return;
    }
    entries.push({location,qty,unit});
  } else {
    for(const row of rows) {
      const qty=Number(row.querySelector("[data-location-qty]").value);
      const unit=row.querySelector("[data-location-unit]").value.trim();
      if(!Number.isInteger(qty)||qty<1) {
        error.textContent="Zadej celé kladné množství pro každé umístění.";
        return;
      }
      if(!unit) {
        error.textContent="Vyplň jednotku množství pro každé umístění.";
        return;
      }

      const rack=row.querySelector("[data-location-rack]")?.value.trim()||"";
      const box=row.querySelector("[data-location-box]")?.value.trim()||"";
      if(!box) {
        error.textContent="";
        row.querySelector("[data-location-box]")?.reportValidity();
        return;
      }
      const location=(part.locations||[]).find(item=>
        String(item.rack||"").toLocaleLowerCase("cs-CZ")===rack.toLocaleLowerCase("cs-CZ")&&
        String(item.box||"").toLocaleLowerCase("cs-CZ")===box.toLocaleLowerCase("cs-CZ")
      )||{rack,box,qty:0,unit,stockedAt:""};

      entries.push({location,qty,unit});
    }
  }

  if(!entries.length) {
    error.textContent="Přidej alespoň jedno umístění.";
    return;
  }

  const receiptTotal=entries.reduce((sum,entry)=>sum+entry.qty,0);
  if(movementSource==="order") {
    const linkedOrder=orderFromReceiptReference(movementOrderRef);
    const remaining=orderReceiptRemaining(linkedOrder);
    if(!linkedOrder||remaining<1) {
      error.textContent="Objednávka už není dostupná nebo nemá platné množství.";
      return;
    }
    if(receiptTotal>remaining) {
      error.textContent=`Naskladnit lze nejvýše zbývajících ${remaining} ${linkedOrder.unit||partUnit(part)}.`;
      return;
    }
  }

  if(isSupervisor()) {
    const requestedAt=new Date().toISOString();
    const requests=entries.map(entry=>({
      id:crypto.randomUUID?.()||`M-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      status:"pending",
      type:"in",
      partId:part.id,
      partName:part.name,
      location:{rack:entry.location.rack||"",box:entry.location.box||""},
      qty:entry.qty,
      unit:entry.unit,
      ...(movementSource==="order"&&movementOrderRef?{source:"order",orderReceiptRef:movementOrderRef}:{}),
      requestedBy:`${currentUser.firstName} ${currentUser.lastName}`,
      requestedAt
    }));

    try {
      await withButtonLoading(button,"Ukládám…",async()=>{
        await enqueueCommit(()=>saveMovementRequestsNow(items=>[...items,...requests],"supervisor"));
        movementElement("dialog","in").close();
        toast(requests.length===1
          ?"Požadavek byl odeslán ke schválení."
          :`Odesláno ke schválení: ${requests.length} příjmů.`);
        resumeScannerAfterMovement("Požadavek odeslán ke schválení. Namiř kameru na další QR kód.");
      });
    } catch(saveError) {
      error.textContent=`Požadavek se nepodařilo uložit: ${saveError.message}`;
    }
    return;
  }

  const nextLocations=(part.locations||[]).map(location=>({...location}));
  const at=new Date().toISOString();
  const newHistory=entries.map(entry=>{
    const rack=String(entry.location.rack||"");
    const box=String(entry.location.box||"");
    let location=nextLocations.find(item=>
      String(item.rack||"").toLocaleLowerCase("cs-CZ")===rack.toLocaleLowerCase("cs-CZ")&&
      String(item.box||"").toLocaleLowerCase("cs-CZ")===box.toLocaleLowerCase("cs-CZ")
    );
    if(!location) {
      location={rack,box,qty:0,unit:entry.unit,stockedAt:""};
      nextLocations.push(location);
    }
    location.qty=Number(location.qty||0)+entry.qty;
    location.unit=entry.unit;
    location.stockedAt=today();
    return {
      at,
      user:currentUser?`${currentUser.firstName} ${currentUser.lastName}`:"Neznámý uživatel",
      type:"in",
      partId:part.id,
      partName:part.name,
      location:formatLocation(location),
      qty:entry.qty,
      unit:entry.unit
    };
  });

  parts=parts.map(item=>item.id===part.id?{...item,locations:nextLocations}:item);
  historyItems=[...historyItems,...newHistory];
  if(movementSource==="order"&&recordOrderReceipts([{
    source:"order",orderReceiptRef:movementOrderRef,qty:receiptTotal,
    unit:entries[0]?.unit||partUnit(part),at
  }])) queueOrderSave();
  render();
  updateUserSettings();
  movementElement("dialog","in").close();
  toast(`Příjem zaznamenán (${entries.length} ${entries.length===1?"umístění":"umístění"}), ukládám na GitHub…`);
  queueMovementSave();
  resumeScannerAfterMovement("Příjem uložen. Namiř kameru na další QR kód.");
}


// =========================================================
// POHYB Z DETAILU DÍLU
// =========================================================

function openMovementFromDetail(mode,source="") {
  if(!requireMovementAccess()) return;

  const linkedOrder=source==="order"?orderFromKey(currentOrderDetailKey):null;
  if(source==="order"&&!linkedOrder) {
    toast("Objednávka už není dostupná.");
    return;
  }
  movementSource=source;
  const id=linkedOrder?linkedOrder.partId:currentDetailId;
  movementOrderRef=linkedOrder?orderReceiptReference(linkedOrder):"";
  movementReturnToScanner=source==="order"?false:detailReturnToScanner;
  detailReturnToScanner=false;

  if(linkedOrder) {
    $("orderDetailDialog")?.close();
    currentOrderDetailKey=null;
  } else {
    $("detailDialog").close();
  }

  selectedPartId=id;
  movementMode=mode;

  const form=movementElement("form",mode);
  $("movementNewLocationSectionHost")?.replaceChildren();
  $("movementNewLocationSectionHost")?.classList.add("hidden");
  form.reset();

  movementElement("part",mode).innerHTML=
    '<option value="">Vyber náhradní díl</option>'+
    parts.map(p=>
      `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.id)})</option>`
    ).join("");

  movementElement("part",mode).value=id;
  movementElement("error",mode).textContent="";
  const dialog=movementElement("dialog",mode);
  dialog.querySelector(".dialog-header .eyebrow").textContent=dialog.dataset[mode==="in"?"eyebrowIn":"eyebrowOut"]||"";
  dialog.querySelector(".dialog-header h2").textContent=dialog.dataset[mode==="in"?"titleIn":"titleOut"]||"";

  updateMovementLocations(mode);
  openDialog(dialog);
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
    if(request.source==="order") {
      recordOrderReceipts([request]);
      await saveOrdersNow();
    }
    await saveApprovedMovementWishlist([request]);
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
  if(!canReviewMovementRequests()) return;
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
  if(!canReviewMovementRequests()) {
    return;
  }
  if(movementRequestApprovalPending.size) {
    toast("Počkej, až se dokončí ukládání již schváleného pohybu.");
    return;
  }

  const button=$("saveNotifications");
  const batchIds=new Set(notificationBatchIds);
  if(!movementRequests.some(request=>
    request.status==="pending"&&batchIds.has(request.id)
  )) {
    closeDialog("notificationsDialog","discard-notifications");
    return;
  }

  try {
    const approvedSomething=await withButtonLoading(button,"Schvaluji…",async()=>{
      await loadAll();
      await refreshMovementRequests();
      const batch=movementRequests.filter(request=>
        request.status==="pending"&&batchIds.has(request.id)
      );
      if(!batch.length) return false;
      const approved=batch;
      const approvedMovements=approved.filter(request=>request.type==="in"||request.type==="out");
      const approvedOrders=approved.filter(request=>request.type==="order");
      const nextParts=parts.map(part=>({...part,locations:(part.locations||[]).map(location=>({...location}))}));
      const nextHistory=historyItems.map(item=>({...item}));
      const reviewer=`${currentUser.firstName} ${currentUser.lastName}`;
      const appliedOrderReceipts=[];

      for(const request of approvedMovements) {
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
        if(request.source==="order") appliedOrderReceipts.push(request);
      }

      const historyChanged=nextHistory.length!==historyItems.length;
      if(historyChanged) await commitAll(nextParts,nextHistory,true);
      if(appliedOrderReceipts.length) {
        recordOrderReceipts(appliedOrderReceipts);
        await enqueueCommit(saveOrdersNow);
      }
      await saveApprovedMovementWishlist(approvedMovements);

      if(approvedOrders.length) {
        const knownOrderIds=new Set(orderItems.map(item=>item.id));
        orderItems=[
          ...orderItems,
          ...approvedOrders
            .filter(request=>!knownOrderIds.has(request.id))
            .map(request=>orderItemFromRequest(request,reviewer))
        ];
        await enqueueCommit(saveOrdersNow);
      }

      const handledIds=new Set(batch.map(request=>request.id));
      if(handledIds.size) {
        await saveMovementRequestsNow(items=>items.filter(item=>!handledIds.has(item.id)),"reviewer");
      }

      await refreshMovementRequests();
      notificationBatchActive=false;
      notificationBatchIds.clear();
      renderNotifications();
      $("notificationsDialog")?.close();
      const summary=[];
      if(approvedMovements.length) summary.push(`${approvedMovements.length} pohybů`);
      if(approvedOrders.length) summary.push(`${approvedOrders.length} objednávek`);
      toast(`Uloženo a schváleno: ${summary.join(" a ")}.`);
      return true;
    });
    if(!approvedSomething) closeDialog("notificationsDialog","discard-notifications");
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


