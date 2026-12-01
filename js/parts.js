// KARTY NÁHRADNÍCH DÍLŮ
// =========================================================

function nextId() {
  return "ND-"+String(
    parts.reduce(
      (m,p)=>Math.max(m,Number((p.id||"").replace("ND-",""))||0),
      0
    )+1
  ).padStart(5,"0");
}

function fillSupplierRow(row,s={}) {
  row.querySelector("[data-supplier-name]").value=s.name||"";
  row.querySelector("[data-supplier-part-number]").value=s.partNumber||"";
  row.querySelector("[data-supplier-price]").value=s.price||"";
  row.querySelector("[data-supplier-currency]").value=s.currency||"";
}

function wireSupplierRow(row) {
  const remove=row.querySelector(".supplier-remove");
  remove.onclick=()=>{
    row.remove();
    updateSupplierRemoveButtons();
    updateWatchedSaveButton($("partForm")?.querySelector('button[type="submit"]'));
  };
}

function addSupplierRow(s={name:"",partNumber:"",price:"",currency:""}) {
  const supplierList=$("suppliers");
  const rowTemplate=$(supplierList.dataset.rowTemplate);
  const row=rowTemplate.content.firstElementChild.cloneNode(true);
  fillSupplierRow(row,s);
  wireSupplierRow(row);

  supplierList.append(row);
  updateSupplierRemoveButtons();
  updateWatchedSaveButton($("partForm")?.querySelector('button[type="submit"]'));
}

function updateSupplierRemoveButtons() {
  const rows=[...$("suppliers").children];
  rows.forEach(row=>{
    const button=row.querySelector(".supplier-remove");
    const hideButton=rows.length<=1;
    row.querySelector(".supplier-row-heading")
      .classList.toggle("supplier-row-heading--full",hideButton);
    button.classList.toggle("hidden",hideButton);
    button.disabled=hideButton;
    button.tabIndex=hideButton?-1:0;
  });
}

function fillPartLocationRow(row,location={}) {
  const rack=row.querySelector("[data-location-rack]");
  const box=row.querySelector("[data-location-box]");
  const qty=row.querySelector("[data-location-qty]");
  const unit=row.querySelector("[data-location-unit]");
  if(rack) rack.value=location.rack||"";
  if(box) box.value=location.box||"";
  if(qty) qty.value=location.qty??"";
  if(unit) unit.value=location.unit||"";
}

function wirePartLocationRow(row) {
  const remove=row.querySelector(".part-location-remove");
  const unitInput=row.querySelector("[data-location-unit]");
  if(unitInput) unitInput.oninput=event=>{
    const unit=event.currentTarget.value;
    $("partLocations").querySelectorAll("[data-location-unit]").forEach(input=>{
      if(input!==event.currentTarget) input.value=unit;
    });
  };
  if(remove) remove.onclick=()=>{
    row.remove();
    updatePartLocationRemoveButtons();
    updateWatchedSaveButton($("partForm")?.querySelector('button[type="submit"]'));
  };
}

function getPartLocationRowTemplate() {
  return $("partLocationRowTemplate");
}

function clonePartLocationRow({includePlace=true,includeQuantity=true}={}) {
  const row=getPartLocationRowTemplate()?.content?.firstElementChild?.cloneNode(true);
  if(!row) return null;

  const placeHost=row.querySelector("[data-location-place-host]");
  const quantityHost=row.querySelector("[data-location-quantity-host]");
  if(includePlace) {
    const place=$("partLocationPlaceTemplate")?.content?.firstElementChild?.cloneNode(true);
    if(place) placeHost.replaceWith(place);
  }
  if(includeQuantity) {
    const quantity=$("partLocationQuantityTemplate")?.content?.firstElementChild?.cloneNode(true);
    if(quantity) quantityHost.replaceWith(quantity);
  }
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
  const title=$("partLocationTitleTemplate")?.content?.firstElementChild?.cloneNode(true);
  const addButton=$("partLocationAddButtonTemplate")?.content?.firstElementChild?.cloneNode(true);
  list.id="partLocations";
  if(title) section.querySelector("[data-location-title-host]").append(title);
  if(addButton) {
    addButton.id="addPartLocation";
    addButton.addEventListener("click",()=>addPartLocationRow());
    section.querySelector("[data-location-footer-host]").append(addButton);
  }
  host.append(section);
  return section;
}

function addPartLocationRow(location=null) {
  const locationList=$("partLocations");
  const row=clonePartLocationRow();
  if(!row) {
    toast("Šablonu řádku umístění se nepodařilo načíst.");
    return;
  }
  fillPartLocationRow(row,location||{rack:"",box:"",qty:"",unit:""});
  wirePartLocationRow(row);
  locationList.append(row);
  updatePartLocationRemoveButtons();
  updateWatchedSaveButton($("partForm")?.querySelector('button[type="submit"]'));
}

function updatePartLocationRemoveButtons() {
  const rows=[...$("partLocations").children];
  rows.forEach(row=>{
    const button=row.querySelector(".part-location-remove");
    const hideButton=rows.length<=1;
    row.querySelector(".part-location-place")
      .classList.toggle("part-location-place--full",hideButton);
    button.classList.toggle("hidden",hideButton);
    button.disabled=hideButton;
    button.tabIndex=hideButton?-1:0;
  });
}

function openPart(id) {
  if(!requirePermission("editParts")) return;

  const locationSection=mountPartLocationSection();
  if(!locationSection) return;

  const p=parts.find(x=>x.id===id);

  currentImageData=null;

  $("partForm").reset();

  $("partId").value=p?.id||"";
  $("dialogTitle").textContent=p?"Upravit kartu":"Nová karta";

  $("partName").value=p?.name||"";
  $("partInternalId").textContent=p?.id||nextId();

  $("partCard").value=p?.internalCard||"";
  $("partCostCenter").value=p?.costCenter||"";
  $("partMachine").value=p?.machine||"";
  $("partMinimum").value=p?.minimumQty??"";
  $("partNote").value=p?.note||"";

  locationSection.classList.toggle("hidden",!!p);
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
  updatePartLocationRemoveButtons();

  const supplierRows=$("suppliers");
  [...supplierRows.children].slice(1).forEach(row=>row.remove());
  const supplierData=p?.suppliers?.length?p.suppliers:[{name:"",partNumber:"",price:"",currency:""}];
  const firstSupplierRow=supplierRows.firstElementChild;
  if(firstSupplierRow) {
    fillSupplierRow(firstSupplierRow,supplierData[0]);
    wireSupplierRow(firstSupplierRow);
  } else {
    addSupplierRow(supplierData[0]);
  }
  supplierData.slice(1).forEach(addSupplierRow);
  updateSupplierRemoveButtons();

  $("imagePreview").classList.toggle("hidden",!p?.image);

  if(p?.image) {
    githubImageData(p.image).then(src=>{
      $("imagePreview").src=src;
    }).catch(()=>{});
  }

  const form=$("partForm");
  const saveButton=form?.querySelector('button[type="submit"]');
  watchSaveButton(saveButton,form,()=>({
    fields:[...form.querySelectorAll("input:not([type=button]):not([type=submit]),select,textarea")]
      .map(field=>field.type==="file"?field.files?.[0]?.name||"":field.value),
    suppliers:[...$("suppliers").children].map(row=>[...row.querySelectorAll("input")].map(input=>input.value)),
    image:currentImageData?.name||""
  }));
  openDialog($("partDialog"),$("partName"));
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

  if(stopIfNothingToSave($("partForm")?.querySelector('button[type="submit"]'),e)) return;

  if(!requirePermission("editParts")) return;

  const id=$("partId").value||$("partInternalId").textContent;
  const old=parts.find(p=>p.id===id);

  const isNew=!old;
  const newLocations=isNew?[...$("partLocations").children].map(row=>{
    const rack=row.querySelector("[data-location-rack]").value.trim();
    const box=row.querySelector("[data-location-box]").value.trim();
    const qtyValue=row.querySelector("[data-location-qty]").value.trim();
    const qty=qtyValue===""?0:Number(qtyValue);
    const unit=row.querySelector("[data-location-unit]").value.trim();
    return {rack,box,qty,unit};
  }):[];

  if(newLocations.some(location=>!Number.isInteger(location.qty)||location.qty<0)) {
    toast("Zadej celé nezáporné množství pro každé umístění.");
    return;
  }

  if(newLocations.some(location=>location.qty>0&&!location.rack&&!location.box)) {
    toast("Vyplň regál nebo box pro každé umístění s množstvím.");
    return;
  }

  if(newLocations.some(location=>location.qty>0&&!location.unit)) {
    toast("Vyplň jednotku pro každé umístění s množstvím.");
    return;
  }

  const savedLocations=newLocations.filter(location=>location.rack||location.box||location.qty>0)
    .map(location=>({...location,stockedAt:location.qty>0?today():""}));

  const p={
    ...(old||{}),
    id,
    name:$("partName").value.trim(),
    unit:savedLocations.find(location=>location.unit)?.unit||old?.unit||partUnit(old),
    partNumber:old?.partNumber||"",
    internalCard:$("partCard").value.trim(),
    costCenter:$("partCostCenter").value.trim(),
    machine:$("partMachine").value.trim(),
    minimumQty:Math.max(0,Number($("partMinimum").value)||0),
    note:$("partNote").value.trim(),

    suppliers:[...$("suppliers").children]
      .map(r=>({
        name:r.querySelector("[data-supplier-name]").value.trim(),
        partNumber:r.querySelector("[data-supplier-part-number]").value.trim(),
        price:r.querySelector("[data-supplier-price]").value.trim(),
        currency:r.querySelector("[data-supplier-currency]").value.trim()
      }))
      .filter(s=>s.name||s.partNumber||s.price||s.currency),

    locations:old?.locations||savedLocations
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


