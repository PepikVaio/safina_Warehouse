function movementElement(name, mode=movementMode) {
  const prefix = mode === "in" ? "receipt" : "issue";

  const suffix = {
    dialog: "Dialog",
    form: "Form",
    part: "Part",
    partId: "PartId",
    location: "Location",
    newLocationFields: "NewLocationFields",
    rack: "NewRack",
    box: "NewBox",
    qty: "Qty",
    unit: "Unit",
    error: "Error",
    cancel: "Cancel",
    submit: "Submit"
  };

  const ending = suffix[name];
  return ending ? $(`${prefix}${ending}`) : null;
}

let movementReturnToScanner=false;

function resumeScannerAfterMovement(message) {
  const shouldReturn=movementReturnToScanner;
  movementReturnToScanner=false;
  if(shouldReturn) void openQrScanner(message);
}

function mountReceiptLocationTemplate() {
  const host=$("receiptLocationFields");
  if(!host||host.firstElementChild) return;

  const row=clonePartLocationRow({includePlace:false});
  if(!row) {
    throw new Error("Chybí šablona umístění a množství.");
  }

  const qtyInput=row.querySelector("[data-location-qty]");
  qtyInput.id="receiptQty";
  qtyInput.min="1";
  qtyInput.value="";
  qtyInput.required=true;
  row.querySelector("[data-location-unit]").id="receiptUnit";
  row.dataset.receiptPrimary="true";

  row.classList.add("receipt-location-row");
  host.append(row);

}

function updateReceiptLocationTitle(show) {
  const host=$("receiptNewLocationTitleHost");
  if(!host) return;
  if(!show) {
    host.replaceChildren();
    return;
  }
  if(host.firstElementChild) return;

  const title=$("partLocationTitleTemplate")?.content?.firstElementChild?.cloneNode(true);
  if(!title) return;
  title.id="receiptNewLocationLabel";
  title.textContent="Nové umístění";
  host.append(title);
}

function updateReceiptAddLocationButton(show) {
  const host=$("receiptAddLocationHost");
  if(!host) return;
  if(!show) {
    host.replaceChildren();
    return;
  }
  if(host.firstElementChild) return;

  const button=$("partLocationAddButtonTemplate")?.content?.firstElementChild?.cloneNode(true);
  if(!button) return;
  button.id="receiptAddLocation";
  button.addEventListener("click",addReceiptLocationRow);
  host.append(button);
}

function updateReceiptLocationRemoveButtons() {
  const rows=[...$("receiptLocationFields").children];
  rows.forEach(row=>{
    const button=row.querySelector(".part-location-remove");
    if(!button) return;
    const hideButton=rows.length<=1;
    row.querySelector("[data-location-place]")
      ?.classList.toggle("part-location-place--full",hideButton);
    button.classList.toggle("hidden",hideButton);
    button.disabled=hideButton;
    button.tabIndex=hideButton?-1:0;
  });
}

function promoteReceiptPrimaryRow(row) {
  if(!row) return;
  row.dataset.receiptPrimary="true";
  delete row.dataset.receiptAdditional;
  const qty=row.querySelector("[data-location-qty]");
  const unit=row.querySelector("[data-location-unit]");
  const rack=row.querySelector("[data-location-rack]");
  const box=row.querySelector("[data-location-box]");
  const placeSection=row.querySelector("[data-location-place-section]");
  if(qty) qty.id="receiptQty";
  if(unit) unit.id="receiptUnit";
  if(rack) rack.id="receiptNewRack";
  if(box) box.id="receiptNewBox";
  if(placeSection) placeSection.id="receiptNewLocationFields";
}

function wireReceiptLocationRemoveButton(row) {
  const button=row?.querySelector(".part-location-remove");
  if(!button) return;
  button.onclick=()=>{
    const host=$("receiptLocationFields");
    const wasPrimary=row.dataset.receiptPrimary==="true";
    row.remove();
    if(wasPrimary) promoteReceiptPrimaryRow(host.firstElementChild);
    updateReceiptLocationRemoveButtons();
    updateMovementEntryFields("in");
  };
}

function addReceiptLocationRow() {
  const host=$("receiptLocationFields");
  const row=clonePartLocationRow();
  if(!host||!row) return;

  const placeSection=row.querySelector("[data-location-place-section]");
  const place=row.querySelector("[data-location-place]");
  const qtyInput=row.querySelector("[data-location-qty]");
  const unitInput=row.querySelector("[data-location-unit]");
  const removeButton=row.querySelector(".part-location-remove");

  placeSection.classList.remove("hidden");
  place.classList.remove("part-location-place--full");
  qtyInput.min="1";
  qtyInput.required=true;
  const selectedPart=parts.find(part=>part.id===movementElement("part","in").value);
  unitInput.value=selectedPart?partUnit(selectedPart):"";
  removeButton.classList.remove("hidden");
  removeButton.disabled=false;
  removeButton.tabIndex=0;
  wireReceiptLocationRemoveButton(row);
  row.classList.add("receipt-location-row");
  row.dataset.receiptAdditional="true";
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
    const primaryRow=$("receiptLocationFields")?.firstElementChild;
    let placeSection=primaryRow?.querySelector("[data-location-place-section]");
    if(isNewLocation&&primaryRow&&!placeSection) {
      const place=$("partLocationPlaceTemplate")?.content?.firstElementChild?.cloneNode(true);
      const placeHost=primaryRow.querySelector("[data-location-place-host]");
      if(place&&placeHost) {
        place.id="receiptNewLocationFields";
        place.querySelector("[data-location-rack]").id="receiptNewRack";
        place.querySelector("[data-location-box]").id="receiptNewBox";
        place.querySelector("[data-location-place]").classList.add("part-location-place--full");
        placeHost.replaceWith(place);
        placeSection=place;
        wireReceiptLocationRemoveButton(primaryRow);
      }
    }
    if(placeSection) placeSection.classList.toggle("hidden",!isNewLocation);
    updateReceiptLocationTitle(isNewLocation);
    updateReceiptLocationRemoveButtons();
    const hasAdditionalRows=!!$("receiptLocationFields")?.querySelector("[data-receipt-additional]");
    updateReceiptAddLocationButton(isNewLocation||hasAdditionalRows);
  }

  if(unitInput) {
    const location=!isNewLocation&&p&&locationSelect?.value!==""
      ?p.locations?.[Number(locationSelect.value)]
      :null;
    unitInput.value=p?(location?.unit||partUnit(p)):"";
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
    $("receiptLocationFields")?.querySelectorAll('[data-receipt-additional] [data-location-unit]')
      .forEach(input=>{input.value=defaultUnit;});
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
  const rows=[...$("receiptLocationFields").children];
  error.textContent="";

  if(!part) {
    error.textContent="Vyber náhradní díl.";
    return;
  }

  const entries=[];
  for(const row of rows) {
    const primary=row.dataset.receiptPrimary==="true";
    const selectedExisting=primary&&locationSelect.value!=="new";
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

    let location;
    if(selectedExisting) {
      location=part.locations?.[Number(locationSelect.value)];
      if(!location) {
        error.textContent="Vyber platné umístění.";
        return;
      }
    } else {
      const rack=row.querySelector("[data-location-rack]")?.value.trim()||"";
      const box=row.querySelector("[data-location-box]")?.value.trim()||"";
      if(!rack&&!box) {
        error.textContent="Vyplň regál nebo vlastní umístění pro každý nový řádek.";
        return;
      }
      location=(part.locations||[]).find(item=>
        String(item.rack||"").toLocaleLowerCase("cs-CZ")===rack.toLocaleLowerCase("cs-CZ")&&
        String(item.box||"").toLocaleLowerCase("cs-CZ")===box.toLocaleLowerCase("cs-CZ")
      )||{rack,box,qty:0,unit,stockedAt:""};
    }

    entries.push({location,qty,unit});
  }

  if(!entries.length) {
    error.textContent="Přidej alespoň jedno umístění.";
    return;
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

function openMovementFromDetail(mode) {
  if(!requireMovementAccess()) return;

  const id=currentDetailId;
  movementReturnToScanner=detailReturnToScanner;
  detailReturnToScanner=false;

  $("detailDialog").close();

  selectedPartId=id;
  movementMode=mode;

  const form=movementElement("form",mode);
  if(mode==="in") {
    mountReceiptLocationTemplate();
    [...$("receiptLocationFields").children].slice(1).forEach(row=>row.remove());
  }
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


