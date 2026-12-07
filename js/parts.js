// KARTY NÁHRADNÍCH DÍLŮ
// =========================================================

let partOrdersRemovedIds=new Set();
let partWishlistRemovedEventKeys=new Set();

function syncDatePlaceholderColor(input) {
  const update=()=>{
    const empty=!input.value;
    input.classList.toggle("is-empty",empty);
    const placeholder=input.parentElement?.querySelector("[data-date-placeholder]");
    if(placeholder) {
      const [year,month,day]=today().split("-");
      placeholder.textContent=`${Number(day)}.${Number(month)}.${year}`;
      placeholder.hidden=!empty;
    }
  };
  input.addEventListener("input",update);
  input.addEventListener("change",update);
  update();
}

function populateWishlistUserSelect(userSelect,selectedUser="") {
  const availableUsers=(usersData?.users||[])
    .map(user=>({
      name:`${user.firstName||""} ${user.lastName||""}`.trim(),
      active:isUserActive(user)
    }))
    .filter(user=>user.name)
    .sort((a,b)=>a.name.localeCompare(b.name,"cs-CZ",{sensitivity:"base"}));
  if(currentUser) {
    const currentName=`${currentUser.firstName||""} ${currentUser.lastName||""}`.trim();
    if(currentName&&!availableUsers.some(user=>user.name===currentName)) {
      availableUsers.push({name:currentName,active:true});
    }
  }
  if(selectedUser&&!availableUsers.some(user=>user.name===selectedUser)) {
    availableUsers.push({name:selectedUser,active:false});
  }
  userSelect.replaceChildren(
    ...availableUsers.map(user=>new Option(`${user.name}${user.active?"":" (deaktivován)"}`,user.name))
  );
  if(selectedUser) {
    userSelect.value=selectedUser;
  } else {
    userSelect.selectedIndex=-1;
  }
  updateSelectPlaceholder(userSelect);
  userSelect.onchange=()=>updateSelectPlaceholder(userSelect);
}

function addPartWishlistRow(item=null) {
  const host=$("partWishlistRequests");
  const template=$(host?.dataset.rowTemplate||"");
  if(!host||!template) return;
  const row=template.content.firstElementChild.cloneNode(true);
  const originalInput=row.querySelector("[data-part-wishlist-original]");
  const selectedUser=item?.user||"";
  populateWishlistUserSelect(row.querySelector("[data-part-wishlist-user]"),selectedUser);
  if(item) {
    originalInput.value=JSON.stringify(item);
    row.querySelector("[data-part-wishlist-date]").value=partOrderDateValue(item.at);
  }
  syncDatePlaceholderColor(row.querySelector("[data-part-wishlist-date]"));
  row.querySelector(".part-wishlist-remove").onclick=()=>{
    if(originalInput.value) {
      try { partWishlistRemovedEventKeys.add(wishlistEventKey(JSON.parse(originalInput.value))); } catch {}
    }
    row.remove();
  };
  host.append(row);
}

function collectPartWishlistRows(part) {
  const host=$("partWishlistRequests");
  if(!host) return [];
  const next=[];
  for(const row of host.children) {
    const date=row.querySelector("[data-part-wishlist-date]").value;
    const user=row.querySelector("[data-part-wishlist-user]").value.trim();
    const originalValue=row.querySelector("[data-part-wishlist-original]").value;
    let original=null;
    if(originalValue) {
      try { original=JSON.parse(originalValue); } catch {}
    }
    if(!date&&!user) {
      if(original) partWishlistRemovedEventKeys.add(wishlistEventKey(original));
      continue;
    }
    if(!user) throw new Error("U každého požadavku Wishlistu vyber uživatele.");

    const effectiveDate=date||partOrderDateValue(new Date());
    const sameDate=original&&partOrderDateValue(original.at)===effectiveDate;
    const unchanged=sameDate&&original.user===user;
    const item=unchanged?original:{
      ...(original||{}),
      id:original?.id||crypto.randomUUID?.()||`W-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      at:date?new Date(`${date}T12:00:00`).toISOString():new Date().toISOString(),
      user,
      partId:part.id,
      partName:part.name,
      totalQty:total(part),
      locations:(part.locations||[]).map(location=>({
        rack:location.rack||"",box:location.box||"",qty:Number(location.qty)||0
      }))
    };
    if(original&&!unchanged) partWishlistRemovedEventKeys.add(wishlistEventKey(original));
    next.push(item);
  }
  return next;
}

function savePartWishlist(part,updatedItems) {
  const desiredKeys=new Set(updatedItems.map(wishlistEventKey));
  const removedKeys=new Set([...partWishlistRemovedEventKeys].filter(key=>!desiredKeys.has(key)));
  const existingForPart=wishlistItems.filter(item=>item.partId===part.id);
  const keptForPart=existingForPart.filter(item=>!removedKeys.has(wishlistEventKey(item)));
  const stableItems=items=>JSON.stringify(items.slice().sort((a,b)=>
    wishlistEventKey(a).localeCompare(wishlistEventKey(b))
  ));
  const changed=stableItems(keptForPart)!==stableItems(updatedItems)||removedKeys.size>0;
  if(!changed) {
    partWishlistRemovedEventKeys=new Set();
    return;
  }

  const removedItems=existingForPart.filter(item=>removedKeys.has(wishlistEventKey(item)));
  removedKeys.forEach(key=>wishlistDeletedEventKeys.add(key));
  partWishlistRemovedEventKeys=new Set();
  wishlistItems=[...wishlistItems.filter(item=>
    item.partId!==part.id&&!wishlistDeletedEventKeys.has(wishlistEventKey(item))
  ),...updatedItems];
  renderWishlist();
  updateNotificationBadge();
  void enqueueCommit(async()=>{
    await saveWishlistNow();
    await removeWishlistNotificationsForItems(removedItems);
  }).catch(error=>toast(`Wishlist se nepodařilo aktualizovat: ${error.message}`));
}

function nextId() {
  return "ND-"+String(
    parts.reduce(
      (m,p)=>Math.max(m,Number((p.id||"").replace("ND-",""))||0),
      0
    )+1
  ).padStart(5,"0");
}

function normalizedCatalogKey(value) {
  return String(value||"").trim().toLocaleLowerCase("cs-CZ");
}

function partMachineSelection() {
  return [...($("partMachine")?.selectedOptions||[])]
    .map(option=>String(option.value||"").trim())
    .filter(Boolean);
}

function partCostCenterSelection() {
  return [...($("partCostCenter")?.selectedOptions||[])]
    .map(option=>String(option.value||"").trim())
    .filter(Boolean);
}

function updatePartCatalogPlaceholder(id) {
  const select=$(id);
  const placeholder=$(`${id}Placeholder`);
  if(!select||!placeholder) return;
  if(select.multiple) {
    const selected=[...select.selectedOptions].filter(option=>option.value);
    const count=selected.length;
    placeholder.textContent=count===1
      ?selected[0].textContent
      :count>1?`Položky: ${count}`:placeholder.dataset.placeholder;
    placeholder.hidden=false;
    placeholder.classList.toggle("is-value",count>0);
    select.classList.toggle("is-empty",count===0);
    select.classList.add("has-overlay-label");
    return;
  }
  const hasSelection=select.selectedIndex>=0;
  placeholder.hidden=hasSelection;
  placeholder.classList.remove("is-value");
  select.classList.toggle("is-empty",!hasSelection);
}

function setPartMachineSelection(values,preserveLegacy=false) {
  const selected=[...new Set((values||[]).map(value=>String(value||"").trim()).filter(Boolean))];
  const allDevices=Array.isArray(catalogsData?.devices)?catalogsData.devices:[];
  const available=[...allDevices].sort((a,b)=>String(a?.name||"").localeCompare(
    String(b?.name||""),"cs-CZ",{sensitivity:"base"}
  ));
  const availableKeys=new Set(available.map(device=>normalizedCatalogKey(device.name)));
  const retained=selected.filter(name=>availableKeys.has(normalizedCatalogKey(name))||preserveLegacy);
  const legacy=retained
    .filter(name=>!availableKeys.has(normalizedCatalogKey(name)))
    .map(name=>({name,legacy:true}));
  const options=[...legacy,...available].sort((a,b)=>String(a?.name||"").localeCompare(
    String(b?.name||""),"cs-CZ",{sensitivity:"base"}
  ));
  const select=$("partMachine");
  if(!select) return;
  select.replaceChildren();
  const seen=new Set();
  options.forEach(device=>{
    const name=String(device.name||"").trim();
    const key=normalizedCatalogKey(name);
    if(!name||seen.has(key)) return;
    seen.add(key);
    const option=new Option(name,name);
    option.selected=retained.some(value=>normalizedCatalogKey(value)===key);
    select.add(option);
  });
  updatePartCatalogPlaceholder("partMachine");
}

function populatePartCatalogFields(part=null) {
  const centerSelect=$("partCostCenter");
  const typeSelect=$("partType");
  const centers=Array.isArray(catalogsData?.costCenters)?catalogsData.costCenters:[];
  const selectedCenters=Array.isArray(part?.costCenters)
    ?part.costCenters.map(value=>String(value||"").trim()).filter(Boolean)
    :String(part?.costCenter||"").split("|").map(value=>value.trim()).filter(Boolean);
  const centerValues=[...centers].sort((a,b)=>String(a).localeCompare(
    String(b),"cs-CZ",{sensitivity:"base"}
  ));
  selectedCenters.forEach(selectedCenter=>{
    if(!centerValues.some(value=>normalizedCatalogKey(value)===normalizedCatalogKey(selectedCenter))) {
      centerValues.push(selectedCenter);
    }
  });
  centerValues.sort((a,b)=>String(a).localeCompare(String(b),"cs-CZ",{sensitivity:"base"}));
  const selectedCenterKeys=new Set(selectedCenters.map(normalizedCatalogKey));
  centerSelect.replaceChildren(
    ...centerValues.map(value=>{
      const option=new Option(value,value);
      option.selected=selectedCenterKeys.has(normalizedCatalogKey(value));
      return option;
    })
  );
  updatePartCatalogPlaceholder("partCostCenter");
  const selectedMachines=Array.isArray(part?.machines)
    ?part.machines
    :part?.machine?[part.machine]:[];
  setPartMachineSelection(selectedMachines,true);

  const types=Array.isArray(catalogsData?.types)?catalogsData.types:[];
  const nameCounts=new Map();
  types.forEach(item=>{
    const key=normalizedCatalogKey(item.name);
    nameCounts.set(key,(nameCounts.get(key)||0)+1);
  });
  const selectedType=String(part?.type||"").trim();
  const selectedCard=String(part?.internalCard||"").trim();
  const typeOptions=[];
  types.map((item,index)=>({item,index})).sort((a,b)=>
    String(a.item?.name||"").localeCompare(String(b.item?.name||""),"cs-CZ",{sensitivity:"base"})||
    String(a.item?.internalCard||"").localeCompare(String(b.item?.internalCard||""),"cs-CZ",{sensitivity:"base"})
  ).forEach(({item,index})=>{
    const name=String(item.name||"").trim();
    const card=String(item.internalCard||"").trim();
    if(!name) return;
    const label=nameCounts.get(normalizedCatalogKey(name))>1&&card?`${name} · ${card}`:name;
    const option=new Option(label,String(index));
    option.dataset.type=name;
    option.dataset.internalCard=card;
    typeOptions.push(option);
  });
  typeSelect.replaceChildren(...typeOptions);
  let matched=types.findIndex(item=>
    normalizedCatalogKey(item.name)===normalizedCatalogKey(selectedType)&&
    normalizedCatalogKey(item.internalCard)===normalizedCatalogKey(selectedCard)
  );
  if(matched<0&&selectedType) {
    matched=types.findIndex(item=>normalizedCatalogKey(item.name)===normalizedCatalogKey(selectedType));
  }
  if(matched>=0) {
    typeSelect.value=String(matched);
  } else if(selectedType) {
    const legacy=new Option(selectedType,`legacy:${selectedType}`);
    legacy.dataset.type=selectedType;
    typeSelect.append(legacy);
    typeSelect.value=legacy.value;
  } else {
    typeSelect.selectedIndex=-1;
  }
  const selectedTypeOption=typeSelect.value;
  typeSelect.replaceChildren(...[...typeSelect.options].sort((a,b)=>
    a.textContent.localeCompare(b.textContent,"cs-CZ",{sensitivity:"base"})
  ));
  if(selectedTypeOption) typeSelect.value=selectedTypeOption;
  else typeSelect.selectedIndex=-1;
  updatePartCatalogPlaceholder("partType");
}

function selectedPartType() {
  return $("partType")?.selectedOptions?.[0]?.dataset.type||"";
}

function supplierCatalogEntries() {
  return Array.isArray(catalogsData?.suppliers)?catalogsData.suppliers:[];
}

function matchingCatalogSuppliers() {
  return supplierCatalogEntries();
}

function updateSelectPlaceholder(select) {
  const placeholder=select?.parentElement?.querySelector("[data-select-placeholder]");
  if(!select||!placeholder) return;
  const hasSelection=select.selectedIndex>=0&&Boolean(select.value);
  placeholder.hidden=hasSelection;
  select.classList.toggle("is-empty",!hasSelection);
}

function populateSupplierNameSelect(select,selectedName="") {
  if(!select) return;
  const suppliers=matchingCatalogSuppliers();
  const names=[...new Set(suppliers.map(supplier=>String(supplier.name||"").trim()).filter(Boolean))]
    .sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  if(selectedName&&!names.some(name=>normalizedCatalogKey(name)===normalizedCatalogKey(selectedName))) {
    names.push(selectedName);
  }
  names.sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  select.replaceChildren(...names.map(name=>new Option(name,name)));
  if(selectedName) select.value=names.find(name=>normalizedCatalogKey(name)===normalizedCatalogKey(selectedName))||"";
  if(!selectedName||!select.value) select.selectedIndex=-1;
  updateSelectPlaceholder(select);
}

function populateSupplierCurrencySelect(select,selectedCurrency="") {
  if(!select) return;
  const currencies=Array.isArray(catalogsData?.currencies)?catalogsData.currencies:[];
  const values=[...new Set(currencies.map(currency=>
    typeof currency==="string"?currency.trim():String(currency?.name||"").trim()
  ).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  if(selectedCurrency&&!values.includes(selectedCurrency)) values.push(selectedCurrency);
  values.sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  select.replaceChildren(...values.map(value=>new Option(value,value)));
  if(selectedCurrency) select.value=selectedCurrency;
  if(!selectedCurrency||!select.value) select.selectedIndex=-1;
  updateSelectPlaceholder(select);
  select.onchange=()=>updateSelectPlaceholder(select);
}

function populatePartUnitSelect(select,selectedUnit="") {
  if(!select) return;
  const units=Array.isArray(catalogsData?.units)?catalogsData.units:[];
  const values=[...new Set(units.map(unit=>
    typeof unit==="string"?unit.trim():String(unit?.name||"").trim()
  ).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  if(selectedUnit&&!values.includes(selectedUnit)) values.push(selectedUnit);
  values.sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  select.replaceChildren(...values.map(value=>new Option(value,value)));
  if(selectedUnit) select.value=selectedUnit;
  if(!selectedUnit||!select.value) select.selectedIndex=-1;
  updateSelectPlaceholder(select);
  select.onchange=()=>{
    updateSelectPlaceholder(select);
    $("partLocations")?.querySelectorAll("[data-location-unit]").forEach(otherSelect=>{
      if(otherSelect===select) return;
      populatePartUnitSelect(otherSelect,select.value);
    });
  };
}

function catalogSupplierContact(name) {
  const supplier=supplierCatalogEntries().find(item=>normalizedCatalogKey(item.name)===normalizedCatalogKey(name));
  if(!supplier) return "";
  const emails=(Array.isArray(supplier.contacts)?supplier.contacts:[])
    .flatMap(contact=>String(contact||"").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)||[]);
  return [...new Set(emails)].join(", ");
}

function normalizeSupplierWebsite(value) {
  const website=String(value||"").trim();
  if(!website||/^[a-z][a-z\d+.-]*:\/\//i.test(website)) return website;
  return `https://${website}`;
}

function fillSupplierRow(row,s={}) {
  populateSupplierNameSelect(row.querySelector("[data-supplier-name]"),s.name||"");
  populateSupplierCurrencySelect(row.querySelector("[data-supplier-currency]"),s.currency||"");
  row.querySelector("[data-supplier-contact]").value=String(s.contact||catalogSupplierContact(s.name||""))
    .split(",")
    .map(contact=>contact.trim())
    .filter(Boolean)
    .join(", ");
  row.querySelector("[data-supplier-part-number]").value=s.partNumber||"";
  row.querySelector("[data-supplier-price]").value=s.price||"";
  row.querySelector("[data-supplier-website]").value=s.website||"";
}

function partSupplierNames() {
  return [...($("suppliers")?.children||[])]
    .map(row=>row.querySelector("[data-supplier-name]")?.value.trim()||"")
    .filter((name,index,names)=>name&&names.indexOf(name)===index);
}

function updatePartOrderSupplierSelect(select,selectedValue=select.value) {
  const names=partSupplierNames().sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  if(selectedValue&&!names.includes(selectedValue)) names.push(selectedValue);
  names.sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  select.replaceChildren(...names.map(name=>new Option(name,name)));
  if(selectedValue) select.value=selectedValue;
  else select.selectedIndex=-1;
  updateSelectPlaceholder(select);
  select.onchange=()=>updateSelectPlaceholder(select);
}

function refreshPartOrderSupplierOptions() {
  document.querySelectorAll("#partOrders [data-part-order-supplier]")
    .forEach(select=>updatePartOrderSupplierSelect(select));
}

function wireSupplierRow(row) {
  const supplierSelect=row.querySelector("[data-supplier-name]");
  const websiteInput=row.querySelector("[data-supplier-website]");
  if(websiteInput) websiteInput.onblur=()=>{
    websiteInput.value=normalizeSupplierWebsite(websiteInput.value);
  };
  supplierSelect.onchange=()=>{
    updateSelectPlaceholder(supplierSelect);
    row.querySelector("[data-supplier-contact]").value=catalogSupplierContact(supplierSelect.value);
    refreshPartOrderSupplierOptions();
  };
  const remove=row.querySelector(".supplier-remove");
  remove.onclick=()=>{
    row.remove();
    refreshPartOrderSupplierOptions();
  };
}

function addSupplierRow(s={name:"",partNumber:"",price:"",currency:""}) {
  const supplierList=$("suppliers");
  const rowTemplate=$(supplierList.dataset.rowTemplate);
  const row=rowTemplate.content.firstElementChild.cloneNode(true);
  fillSupplierRow(row,s);
  wireSupplierRow(row);

  supplierList.append(row);
  refreshPartOrderSupplierOptions();
}

function partOrderDateValue(value) {
  if(!value) return "";
  if(/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return String(value);
  const date=new Date(value);
  if(!Number.isFinite(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}

function partOrderCodeDigits(value) {
  return String(value??"").replace(/\D/g,"");
}

function addPartOrderRow(order=null) {
  const host=$("partOrders");
  const template=$(host.dataset.rowTemplate);
  if(!host||!template) return;
  const row=template.content.firstElementChild.cloneNode(true);
  row.querySelector("[data-part-order-id]").value=order?.id||"";
  const naqInput=row.querySelector("[data-part-order-naq]");
  const naoInput=row.querySelector("[data-part-order-nao]");
  naqInput.value=partOrderCodeDigits(order?.naq);
  naoInput.value=partOrderCodeDigits(order?.nao);
  [naqInput,naoInput].forEach(input=>{
    input.addEventListener("input",()=>{
      const digits=partOrderCodeDigits(input.value);
      if(input.value!==digits) input.value=digits;
    });
  });
  const supplierSelect=row.querySelector("[data-part-order-supplier]");
  const selectedSupplier=order?.supplier||"";
  updatePartOrderSupplierSelect(supplierSelect,selectedSupplier);
  row.querySelector("[data-part-order-qty]").value=Number(order?.qty)>0?order.qty:"";
  const dateInput=row.querySelector("[data-part-order-date]");
  dateInput.value=partOrderDateValue(order?.at);
  syncDatePlaceholderColor(dateInput);
  const orderNote=row.querySelector("[data-part-order-note]");
  orderNote.value=order?.note||"";
  orderNote.addEventListener("input",()=>fitTextareaToContent(orderNote));
  row.querySelector(".part-order-remove").onclick=()=>{
    const id=row.querySelector("[data-part-order-id]").value;
    if(id) partOrdersRemovedIds.add(id);
    row.remove();
  };
  host.append(row);
  requestAnimationFrame(()=>fitTextareaToContent(orderNote));
}

function collectPartOrderRows(part) {
  const partId=part.id;
  const existing=orderItems.filter(item=>item.partId===partId);
  const rows=[...($("partOrders")?.children||[])];
  if(!rows.length) return existing.filter(item=>!partOrdersRemovedIds.has(item.id));

  const currentUserName=currentUser?`${currentUser.firstName} ${currentUser.lastName}`:"Neznámý uživatel";
  const next=rows.map(row=>{
    const id=row.querySelector("[data-part-order-id]").value||crypto.randomUUID?.()||`O-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const previous=existing.find(item=>item.id===id);
    const supplierName=row.querySelector("[data-part-order-supplier]").value.trim();
    const supplier=(part.suppliers||[]).find(item=>item.name===supplierName)||{};
    const qtyValue=row.querySelector("[data-part-order-qty]").value.trim();
    const date=row.querySelector("[data-part-order-date]").value;
    const note=row.querySelector("[data-part-order-note]").value.trim();
    const naq=partOrderCodeDigits(row.querySelector("[data-part-order-naq]").value);
    const nao=partOrderCodeDigits(row.querySelector("[data-part-order-nao]").value);
    const startsDeliveryTerm=Boolean(naq)&&(!partOrderCodeDigits(previous?.naq)||!previous?.expectedAt);
    if(!previous&&!supplierName&&!qtyValue&&!naq&&!nao&&!date&&!note) return null;
    if(qtyValue&&(!Number.isInteger(Number(qtyValue))||Number(qtyValue)<1)) {
      throw new Error("Množství objednávky musí být celé kladné číslo.");
    }
    const at=date?new Date(`${date}T12:00:00`).toISOString():previous?.at||new Date().toISOString();
    return {
      ...(previous||{}),
      id,
      at,
      user:previous?.user||currentUserName,
      partId,
      partName:part.name,
      naq,
      nao,
      supplier:supplierName,
      partNumber:previous?.partNumber||supplier.partNumber||"",
      qty:qtyValue?Number(qtyValue):previous?.qty||"",
      unit:part.unit||partUnit(part),
      price:previous?.price||supplier.price||"",
      currency:previous?.currency||supplier.currency||"",
      expectedAt:startsDeliveryTerm?dateOneMonthAfter(new Date()):previous?.expectedAt||"",
      received:Boolean(previous?.received),
      partNote:part.note||"",
      internalCard:part.internalCard||"",
      note
    };
  }).filter(Boolean);

  const rowIds=new Set(next.map(item=>item.id));
  const unchangedExisting=existing.filter(item=>!rowIds.has(item.id)&&!partOrdersRemovedIds.has(item.id));
  return [...unchangedExisting,...next];
}

function fillPartLocationRow(row,location={}) {
  const rack=row.querySelector("[data-location-rack]");
  const box=row.querySelector("[data-location-box]");
  const qty=row.querySelector("[data-location-qty]");
  const unit=row.querySelector("[data-location-unit]");
  if(rack) {
    populatePartLocationRackSelect(rack,location.rack||"");
  }
  if(box) box.value=location.box||"";
  if(qty) qty.value=location.qty??"";
  if(unit) populatePartUnitSelect(unit,location.unit||"");
}

function wirePartLocationRow(row) {
  const remove=row.querySelector(".part-location-remove");
  const unitSelect=row.querySelector("[data-location-unit]");
  if(unitSelect) unitSelect.onchange=()=>{
    updateSelectPlaceholder(unitSelect);
    $("partLocations").querySelectorAll("[data-location-unit]").forEach(otherSelect=>{
      if(otherSelect!==unitSelect) populatePartUnitSelect(otherSelect,unitSelect.value);
    });
  };
  if(remove) remove.onclick=()=>{
    row.remove();
  };
}

function updatePartLocationRackPlaceholder(select) {
  const placeholder=select?.parentElement?.querySelector("[data-location-rack-placeholder]");
  if(!select||!placeholder) return;
  const selected=Boolean(select.value);
  placeholder.hidden=selected;
  select.classList.toggle("is-empty",!selected);
}

function populatePartLocationRackSelect(select,selectedValue="") {
  if(!select) return;
  const racks=Array.isArray(catalogsData?.racks)?catalogsData.racks:[];
  const values=racks.map(rack=>typeof rack==="string"?rack:String(rack?.name||""))
    .map(value=>value.trim())
    .filter(Boolean)
    .sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  if(selectedValue&&!values.includes(selectedValue)) values.push(selectedValue);
  values.sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  select.replaceChildren(...values.map(value=>new Option(value,value)));
  if(selectedValue) select.value=selectedValue;
  else select.selectedIndex=-1;
  select.onchange=()=>updatePartLocationRackPlaceholder(select);
  updatePartLocationRackPlaceholder(select);
}

function clonePartLocationRow(list) {
  const rowTemplate=list?.closest("[data-part-location-section]")
    ?.querySelector("template[data-location-row-template]");
  const row=rowTemplate?.content?.firstElementChild?.cloneNode(true);
  if(!row) return null;
  populatePartLocationRackSelect(row.querySelector("[data-location-rack]"));
  populatePartUnitSelect(row.querySelector("[data-location-unit]"));
  return row;
}

function mountPartLocationSection() {
  const host=$("partLocationSectionHost");
  if(!host) return null;
  if(host.firstElementChild) return host.firstElementChild;

  const template=$(host.dataset.sectionTemplate);
  const section=template?.content?.firstElementChild?.cloneNode(true);
  if(!section) {
    toast("Šablonu umístění se nepodařilo načíst.");
    return null;
  }

  section.id="partLocationSection";
  const list=section.querySelector("[data-location-list]");
  list.id="partLocations";
  const addButton=section.querySelector("[data-add-location]");
  addButton.id="addPartLocation";
  addButton.addEventListener("click",()=>addPartLocationRow());
  host.append(section);
  return section;
}

function addPartLocationRow(location=null) {
  const locationList=$("partLocations");
  const row=clonePartLocationRow(locationList);
  if(!row) {
    toast("Šablonu řádku umístění se nepodařilo načíst.");
    return;
  }
  fillPartLocationRow(row,location||{rack:"",box:"",qty:"",unit:""});
  wirePartLocationRow(row);
  locationList.append(row);
}

function fitTextareaToContent(textarea) {
  if(!textarea) return;
  textarea.style.height="auto";
  const style=getComputedStyle(textarea);
  let height=textarea.scrollHeight;
  if(style.boxSizing!=="border-box") {
    height-=parseFloat(style.paddingTop)||0;
    height-=parseFloat(style.paddingBottom)||0;
  }
  textarea.style.height=`${height}px`;
}

function fitPartNote() {
  fitTextareaToContent($("partNote"));
}

function openPart(id) {
  if(!requirePermission("editParts")) return;

  if(!mountPartLocationSection()) return;

  const p=parts.find(x=>x.id===id);

  currentImageData=null;

  $("partForm").reset();

  $("partId").value=p?.id||"";
  $("dialogTitle").textContent=p?"Upravit kartu":"Nová karta";
  $("deletePartButton")?.classList.toggle("hidden",!p);
  const catalogButton=$("partCatalogsBtn");
  if(catalogButton) {
    catalogButton.textContent=p?"":"Zobrazit seznamy";
    catalogButton.classList.toggle("catalog-list-button--icon-only",Boolean(p));
    catalogButton.setAttribute("aria-label",p?"Seznamy":"Zobrazit seznamy");
  }

  $("partName").value=p?.name||"";
  $("partInternalId").textContent=p?.id||nextId();

  $("partCard").value=p?.internalCard||"";
  populatePartCatalogFields(p);
  $("partMinimum").value=p?.minimumQty??"";
  $("partNote").value=p?.note||"";
  $("partTags").value=partTags(p).map(tag=>tag.toLocaleLowerCase("cs-CZ")).join(", ");

  const locationRows=$("partLocations");
  [...locationRows.children].slice(1).forEach(row=>row.remove());
  const locationData=p?.locations?.length?p.locations:[{rack:"",box:"",qty:"",unit:""}];
  const firstLocationRow=locationRows.firstElementChild;
  if(firstLocationRow) {
    fillPartLocationRow(firstLocationRow,locationData[0]);
    wirePartLocationRow(firstLocationRow);
  } else {
    addPartLocationRow(locationData[0]);
  }
  locationData.slice(1).forEach(addPartLocationRow);

  const supplierRows=$("suppliers");
  [...supplierRows.children].slice(1).forEach(row=>row.remove());
  const supplierData=p?.suppliers?.length?p.suppliers:[{name:"",contact:"",partNumber:"",price:"",currency:"",website:""}];
  const firstSupplierRow=supplierRows.firstElementChild;
  if(firstSupplierRow) {
    fillSupplierRow(firstSupplierRow,supplierData[0]);
    wireSupplierRow(firstSupplierRow);
  } else {
    addSupplierRow(supplierData[0]);
  }
  supplierData.slice(1).forEach(addSupplierRow);
  refreshPartOrderSupplierOptions();

  const partOrderList=$("partOrders");
  partOrderList?.replaceChildren();
  partOrdersRemovedIds=new Set();
  orderItems
    .filter(item=>item.partId===p?.id&&!item.received&&item.status!=="received"&&item.status!=="delivered")
    .forEach(item=>addPartOrderRow(item));
  if(!partOrderList?.children.length) addPartOrderRow();

  const partWishlistList=$("partWishlistRequests");
  partWishlistList?.replaceChildren();
  partWishlistRemovedEventKeys=new Set();
  wishlistItems
    .filter(item=>item.partId===p?.id)
    .sort((a,b)=>String(a.at||"").localeCompare(String(b.at||"")))
    .forEach(item=>addPartWishlistRow(item));
  if(!partWishlistList?.children.length) addPartWishlistRow();

  const imagePreview=$("imagePreview");
  imagePreview.src="assets/images/no-image.svg";
  imagePreview.classList.remove("hidden");

  if(p?.image) {
    const previewPartId=p.id;
    githubImageData(p.image).then(src=>{
      if($("partId").value===previewPartId&&$("partDialog")?.open) {
        imagePreview.src=src;
      }
    }).catch(()=>{});
  }

  openDialog($("partDialog"),$("partName"));
  requestAnimationFrame(fitPartNote);
}

async function githubImageData(path) {
  const f=await apiGet(path);

  if(!f?.content) {
    throw new Error("Obrázek se nepodařilo načíst z GitHubu.");
  }

  const ext=(path.split(".").pop()||"jpg").toLowerCase();

  const mime=
    ext==="png"?"image/png":
    ext==="webp"?"image/webp":
    ext==="gif"?"image/gif":
    "image/jpeg";

  return `data:${mime};base64,${f.content.replace(/\n/g,"")}`;
}

async function optimizeImage(file) {
  const bitmap=await createImageBitmap(file);

  const scale=Math.min(
    1,
    1200/Math.max(bitmap.width,bitmap.height)
  );

  const canvas=document.createElement("canvas");

  canvas.width=Math.round(bitmap.width*scale);
  canvas.height=Math.round(bitmap.height*scale);

  canvas.getContext("2d").drawImage(
    bitmap,
    0,
    0,
    canvas.width,
    canvas.height
  );

  const data=canvas.toDataURL("image/jpeg",0.78).split(",")[1];

  if(data.length>1300000) {
    throw new Error("Obrázek je i po zmenšení příliš velký. Vyber menší obrázek.");
  }

  return data;
}

function previewImage(e) {
  const f=e.target.files?.[0];

  if(!f) return;

  if(!f.type.startsWith("image/")) {
    toast("Vyber obrázek.");
    return;
  }

  currentImageData=f;

  $("imagePreview").src=URL.createObjectURL(f);
  $("imagePreview").classList.remove("hidden");
}

async function savePart(e) {
  e.preventDefault();


  if(!requirePermission("editParts")) return;

  const id=$("partId").value||$("partInternalId").textContent;
  const old=parts.find(p=>p.id===id);

  const isNew=!old;
  const formLocations=[...$("partLocations").children].map(row=>{
    const rack=row.querySelector("[data-location-rack]").value.trim();
    const box=row.querySelector("[data-location-box]").value.trim();
    const qtyValue=row.querySelector("[data-location-qty]").value.trim();
    const qty=qtyValue===""?0:Number(qtyValue);
    const unit=row.querySelector("[data-location-unit]").value.trim();
    return {rack,box,qty,unit};
  });

  if(formLocations.some(location=>!Number.isInteger(location.qty)||location.qty<0)) {
    toast("Zadej celé nezáporné množství pro každé umístění.");
    return;
  }

  if(formLocations.some(location=>location.qty>0&&!location.rack&&!location.box)) {
    toast("Vyplň regál nebo box pro každé umístění s množstvím.");
    return;
  }

  if(formLocations.some(location=>location.qty>0&&!location.unit)) {
    toast("Vyplň jednotku pro každé umístění s množstvím.");
    return;
  }

  const oldLocations=Array.isArray(old?.locations)?old.locations:[];
  const unusedOldLocationIndexes=new Set(oldLocations.map((_,index)=>index));
  const locationKey=location=>`${String(location.rack||"").trim().toLocaleLowerCase("cs-CZ")}\u0000${String(location.box||"").trim().toLocaleLowerCase("cs-CZ")}`;
  const savedLocations=formLocations
    .map((location,index)=>{
      const key=locationKey(location);
      let oldIndex=oldLocations.findIndex((previous,previousIndex)=>
        unusedOldLocationIndexes.has(previousIndex)&&locationKey(previous)===key
      );
      if(oldIndex<0&&unusedOldLocationIndexes.has(index)) oldIndex=index;
      const previous=oldIndex>=0?oldLocations[oldIndex]:null;
      if(oldIndex>=0) unusedOldLocationIndexes.delete(oldIndex);
      return {
        ...location,
        stockedAt:previous?.stockedAt||(location.qty>0?today():"")
      };
    })
    .filter(location=>location.rack||location.box||location.qty>0);

  const p={
    ...(old||{}),
    id,
    name:$("partName").value.trim(),
    unit:savedLocations.find(location=>location.unit)?.unit||old?.unit||partUnit(old),
    partNumber:old?.partNumber||"",
    internalCard:$("partCard").value.trim(),
    type:selectedPartType().trim(),
    costCenters:partCostCenterSelection(),
    costCenter:partCostCenterSelection().join(" | "),
    machines:partMachineSelection(),
    machine:partMachineSelection().join(" | "),
    minimumQty:Math.max(0,Number($("partMinimum").value)||0),
    note:$("partNote").value.trim(),
    tags:partTags({tags:$("partTags").value.split(/[;,\n]/)})
      .map(tag=>tag.toLocaleLowerCase("cs-CZ")),

    suppliers:[...$("suppliers").children]
      .map(r=>({
        name:r.querySelector("[data-supplier-name]").value.trim(),
        contact:r.querySelector("[data-supplier-contact]").value.trim(),
        partNumber:r.querySelector("[data-supplier-part-number]").value.trim(),
        price:r.querySelector("[data-supplier-price]").value.trim(),
        currency:r.querySelector("[data-supplier-currency]").value.trim(),
        website:normalizeSupplierWebsite(r.querySelector("[data-supplier-website]").value)
      }))
      .filter(s=>s.name||s.contact||s.partNumber||s.price||s.currency||s.website),

    locations:savedLocations
  };

  let updatedPartOrders;
  try {
    updatedPartOrders=collectPartOrderRows(p);
  } catch(error) {
    toast(error.message);
    return;
  }
  let updatedPartWishlist;
  try {
    updatedPartWishlist=collectPartWishlistRows(p);
  } catch(error) {
    toast(error.message);
    return;
  }
  const savePartOrders=()=>{
    const currentPartOrders=orderItems.filter(item=>item.partId===p.id);
    const nextOrders=[
      ...orderItems.filter(item=>item.partId!==p.id),
      ...updatedPartOrders
    ];
    if(JSON.stringify(nextOrders)!==JSON.stringify(orderItems)) {
      const retainedIds=new Set(updatedPartOrders.map(item=>item.id).filter(Boolean));
      currentPartOrders.forEach(item=>{
        if(item.id&&!retainedIds.has(item.id)) orderDeletedIds.add(item.id);
      });
      orderItems=nextOrders;
      queueOrderSave();
    }
  };

  const imageFile=currentImageData;
  currentImageData=null;

  const next=parts.slice();
  const i=next.findIndex(x=>x.id===id);

  if(i>=0) {
    next[i]=p;
  } else {
    next.push(p);
  }

  // Pokud karta vzniká rovnou s naskladněnými kusy, zaeviduj každý
  // nenulový skladový řádek jako příjem. Prázdná karta historii nemění.
  if(isNew) {
    const user=currentUser
      ? `${currentUser.firstName} ${currentUser.lastName}`
      : "Neznámý uživatel";
    const receipts=(p.locations||[])
      .filter(loc=>Number(loc.qty)>0)
      .map(loc=>({
        at:new Date().toISOString(),
        user,
        type:"in",
        partId:p.id,
        partName:p.name,
        location:formatLocation(loc),
        qty:Number(loc.qty),
        unit:partUnit(p)
      }));
    if(receipts.length) historyItems=[...historyItems,...receipts];
  }

  if(notificationRequestToApproveOnPartSave) {
    const requestId=notificationRequestToApproveOnPartSave;
    try {
      await approveEditedMovementRequest(requestId,next);
      savePartOrders();
      savePartWishlist(p,updatedPartWishlist);
      notificationRequestToApproveOnPartSave=null;
      $("partDialog").close();
      toast("Karta byla upravena a pohyb schválen.");
      if(imageFile) {
        void uploadImage(imageFile,id)
          .then(path=>{
            const savedPart=parts.find(item=>item.id===id);
            if(!savedPart) return;
            savedPart.image=path;
            queueMovementSave();
          })
          .catch(error=>toast(`Karta je uložená, ale obrázek se nepodařilo nahrát. ${error.message}`));
      }
    } catch(error) {
      toast(`Kartu a pohyb se nepodařilo uložit: ${error.message}`);
    }
    return;
  }

  parts=next;
  savePartOrders();
  savePartWishlist(p,updatedPartWishlist);
  render();
  updateUserSettings();
  $("partDialog").close();
  toast(isNew?"Karta přidána, ukládám na GitHub…":"Karta upravena, ukládám na GitHub…");
  queueMovementSave();

  // Nahrání obrázku běží na pozadí; uložení karty na něj nečeká.
  if(imageFile) {
    void uploadImage(imageFile,id)
      .then(path=>{
        const savedPart=parts.find(item=>item.id===id);
        if(!savedPart) return;
        savedPart.image=path;
        queueMovementSave();
      })
      .catch(error=>toast(`Karta je uložená, ale obrázek se nepodařilo nahrát. ${error.message}`));
  }
}

async function deletePartFromForm() {
  if(!requirePermission("editParts")) return;

  const id=$("partId").value;
  const part=parts.find(item=>item.id===id);
  if(!part) return;

  if(!confirm(`Opravdu smazat kartu „${part.name}“ (${part.id}) ze skladu?`)) return;

  const button=$("deletePartButton");
  try {
    await withButtonLoading(button,"Mažu…",async()=>{
      setState("Mažu kartu ze skladu na GitHubu…");
      await enqueueCommit(async()=>{
        const nextParts=parts.filter(item=>item.id!==id);
        fileState.data=await writeFile(
          "data.json",
          JSON.stringify({parts:nextParts},null,2),
          fileState.data
        );
        parts=nextParts;
      });

      render();
      updateUserSettings();
      setState(`GitHub · ${roleLabel(currentRole)}`);
      $("partDialog").close();
      toast("Karta byla smazána ze skladu.");
    });
  } catch(error) {
    setState("Uložení selhalo");
    toast(`Kartu se nepodařilo smazat ze skladu. ${error.message}`);
  }
}


