// SPRÁVA SEZNAMŮ KATALOGU
// =========================================================

let catalogManagerDraft=null;
let catalogEditingCategory=null;
let catalogEditingIndex=null;
let catalogManagerPendingItem=null;
let catalogManagerSourceIndexes=null;
let catalogManagerOriginalParts=null;
let catalogSearchTimer=null;

const CATALOG_MANAGER_CATEGORIES={
  costCenters:{label:"Střediska",kind:"text"},
  devices:{label:"Zařízení",kind:"device"},
  types:{label:"Typy",kind:"type"},
  suppliers:{label:"Dodavatelé",kind:"supplier"},
  racks:{label:"Regály",kind:"text"},
  currencies:{label:"Měny",kind:"text"},
  units:{label:"Jednotky",kind:"text"}
};

function catalogManagerCategory() {
  return $("catalogCategory")?.value||"costCenters";
}

function catalogManagerName(entry,key) {
  if(typeof entry==="string") return entry.trim();
  if(key==="racks") return String(entry?.name||"").trim();
  return String(entry?.name||"").trim();
}

function catalogManagerDetail(entry,key) {
  if(!entry||typeof entry!=="object") return "";
  if(key==="types") return String(entry.internalCard||"").trim();
  if(key==="suppliers") {
    const contacts=Array.isArray(entry.contacts)?entry.contacts:[entry.contact].filter(Boolean);
    return contacts.map(contact=>String(contact||"").trim()).filter(Boolean).join(", ");
  }
  return "";
}

function sortCatalogManagerDraft() {
  for(const key of Object.keys(CATALOG_MANAGER_CATEGORIES)) {
    const entries=catalogManagerDraft?.[key]||[];
    const sources=catalogManagerSourceIndexes?.[key]||[];
    const rows=entries.map((entry,index)=>({entry,source:sources[index]}));
    rows.sort((a,b)=>
      catalogManagerName(a.entry,key).localeCompare(catalogManagerName(b.entry,key),"cs-CZ",{sensitivity:"base"})||
      catalogManagerDetail(a.entry,key).localeCompare(catalogManagerDetail(b.entry,key),"cs-CZ",{sensitivity:"base"})
    );
    catalogManagerDraft[key]=rows.map(row=>row.entry);
    catalogManagerSourceIndexes[key]=rows.map(row=>row.source);
  }
}

function renderCatalogManagerCategory() {
  const key=catalogManagerCategory();
  const config=CATALOG_MANAGER_CATEGORIES[key];
  const list=$("catalogManagerItems");
  const template=$("catalog-manager-row");
  const entries=catalogManagerDraft?.[key];
  if(!config||!list||!template) return;

  list.replaceChildren();
  const search=normalizedCatalogKey($("catalogSearch")?.value||"");
  const selectedOption=$("catalogCategory")?.selectedOptions?.[0];
  let visibleCount=0;
  (Array.isArray(entries)?entries:[]).forEach((entry,index)=>{
    const name=catalogManagerName(entry,key);
    const editing=catalogEditingCategory===key&&catalogEditingIndex===index;
    if(!name&&!editing) return;
    const row=template.content.firstElementChild.cloneNode(true);
    row.classList.toggle("is-editing",editing);
    const detail=catalogManagerDetail(entry,key);
    const nameLabel=row.querySelector("[data-catalog-item-name]");
    const nameInput=row.querySelector('[data-catalog-edit-field="name"]');
    nameLabel.textContent=name;
    nameLabel.hidden=editing;
    nameInput.value=name;
    nameInput.placeholder=selectedOption?.dataset.namePlaceholder||"Název položky";
    nameInput.hidden=!editing;
    nameInput.dataset.catalogIndex=String(index);
    const detailElement=row.querySelector("[data-catalog-item-detail]");
    detailElement.textContent=detail;
    detailElement.hidden=!detail||editing;
    const extraInput=row.querySelector('[data-catalog-edit-field="extra"]');
    extraInput.value=detail;
    extraInput.placeholder=selectedOption?.dataset.extraPlaceholder||"Doplňující údaj";
    extraInput.hidden=!editing||!(config.kind==="type"||config.kind==="supplier");
    extraInput.dataset.catalogIndex=String(index);
    row.querySelector("[data-catalog-remove]").dataset.catalogIndex=String(index);
    row.querySelector("[data-catalog-edit]").dataset.catalogIndex=String(index);
    if(search&&!editing&&!normalizedCatalogKey(`${name} ${detail}`).includes(search)) return;
    visibleCount++;
    list.append(row);
  });
  if(!visibleCount) {
    const empty=document.createElement("p");
    empty.className="muted";
    empty.textContent=search?"Nic se nenašlo.":"V tomto seznamu zatím nic není.";
    list.append(empty);
  }
}

function filterCatalogManagerItems() {
  clearTimeout(catalogSearchTimer);
  catalogSearchTimer=setTimeout(()=>renderCatalogManagerCategory(),300);
}

function openCatalogManager() {
  catalogEditingCategory=null;
  catalogEditingIndex=null;
  catalogManagerPendingItem=null;
  catalogManagerDraft=JSON.parse(JSON.stringify(catalogsData||{}));
  catalogManagerOriginalParts=JSON.parse(JSON.stringify(parts||[]));
  for(const key of Object.keys(CATALOG_MANAGER_CATEGORIES)) {
    if(!Array.isArray(catalogManagerDraft[key])) catalogManagerDraft[key]=[];
  }
  catalogManagerSourceIndexes=Object.fromEntries(
    Object.keys(CATALOG_MANAGER_CATEGORIES).map(key=>[
      key,
      catalogManagerDraft[key].map((_,index)=>index)
    ])
  );
  sortCatalogManagerDraft();
  $("catalogSearch").value="";
  renderCatalogManagerCategory();
  openDialog($("catalogManagerDialog"));
}

function addCatalogManagerItem() {
  if(!catalogManagerDraft) return;
  const key=catalogManagerCategory();
  const config=CATALOG_MANAGER_CATEGORIES[key];
  if(catalogManagerPendingItem) {
    const pendingInput=document.querySelector(
      `#catalogManagerItems [data-catalog-edit-field="name"][data-catalog-index="${catalogManagerPendingItem.index}"]`
    );
    if(pendingInput&&!pendingInput.value.trim()) {
      pendingInput.focus();
      return;
    }
    catalogManagerPendingItem=null;
  }

  const index=catalogManagerDraft[key].push(catalogManagerEntry(config,"",""))-1;
  catalogManagerSourceIndexes[key].push(null);
  catalogManagerPendingItem={category:key,index};
  catalogEditingCategory=key;
  catalogEditingIndex=index;
  $("catalogSearch").value="";
  renderCatalogManagerCategory();
  document.querySelector(
    `#catalogManagerItems [data-catalog-edit-field="name"][data-catalog-index="${index}"]`
  )?.focus();
}

function catalogManagerEntry(config,name,extra) {
  if(config.kind==="type") return {name,internalCard:extra};
  if(config.kind==="supplier") {
    return {name,contacts:[...new Set(extra.split(",").map(value=>value.trim()).filter(Boolean))]};
  }
  if(config.kind==="device") return {name};
  return name;
}

function discardPendingCatalogItemForCategoryChange() {
  const pending=catalogManagerPendingItem;
  if(!pending) return;
  const entry=catalogManagerDraft?.[pending.category]?.[pending.index];
  if(!catalogManagerName(entry,pending.category)) {
    catalogManagerDraft[pending.category].splice(pending.index,1);
    catalogManagerSourceIndexes?.[pending.category]?.splice(pending.index,1);
  }
  catalogManagerPendingItem=null;
}

function markPendingCatalogItemComplete(input) {
  if(!catalogManagerPendingItem||input.dataset.catalogEditField!=="name") return;
  if(input.value.trim()) catalogManagerPendingItem=null;
}

function editCatalogManagerItem(button) {
  if(!catalogManagerDraft) return;
  const key=catalogManagerCategory();
  const index=Number(button.dataset.catalogIndex);
  const entry=catalogManagerDraft[key]?.[index];
  if(!entry) return;
  if(catalogEditingCategory===key&&catalogEditingIndex===index) {
    catalogEditingCategory=null;
    catalogEditingIndex=null;
    renderCatalogManagerCategory();
    return;
  }
  catalogEditingCategory=key;
  catalogEditingIndex=index;
  renderCatalogManagerCategory();
  document.querySelector(`[data-catalog-edit-field="name"][data-catalog-index="${index}"]`)?.focus();
}

function updateCatalogManagerInlineValue(event) {
  const input=event.target.closest("[data-catalog-edit-field]");
  if(!input||!catalogManagerDraft) return;
  const key=catalogManagerCategory();
  const entries=catalogManagerDraft[key];
  const index=Number(input.dataset.catalogIndex);
  if(!Number.isInteger(index)||index<0||index>=entries.length) return;
  const entry=entries?.[index];

  if(input.dataset.catalogEditField==="name") {
    if(typeof entry==="string") entries[index]=input.value;
    else entry.name=input.value;
    markPendingCatalogItemComplete(input);
  } else if(CATALOG_MANAGER_CATEGORIES[key].kind==="type") {
    entry.internalCard=input.value;
  } else if(CATALOG_MANAGER_CATEGORIES[key].kind==="supplier") {
    entry.contacts=[...new Set(input.value.split(",").map(value=>value.trim()).filter(Boolean))];
  }
}

function validateCatalogManagerDraft() {
  for(const [key,config] of Object.entries(CATALOG_MANAGER_CATEGORIES)) {
    const originalCounts=new Map();
    const draftCounts=new Map();
    const originalEntries=catalogsData[key]||[];
    const uniqueKeyFor=entry=>{
      const name=catalogManagerName(entry,key);
      const extra=config.kind==="type"?String(entry?.internalCard||""):"";
      return `${normalizedCatalogKey(name)}\u0000${normalizedCatalogKey(extra)}`;
    };
    originalEntries.forEach(entry=>{
      const uniqueKey=uniqueKeyFor(entry);
      originalCounts.set(uniqueKey,(originalCounts.get(uniqueKey)||0)+1);
    });
    for(const entry of catalogManagerDraft[key]||[]) {
      const name=catalogManagerName(entry,key);
      if(!name) {
        toast(`Každá položka v seznamu ${config.label.toLocaleLowerCase("cs-CZ")} musí mít název.`);
        return false;
      }
      const uniqueKey=uniqueKeyFor(entry);
      draftCounts.set(uniqueKey,(draftCounts.get(uniqueKey)||0)+1);
    }
    for(const [duplicateKey,count] of draftCounts) {
      // Allow one new name even when it did not exist in the source list;
      // preserve any duplicate rows that were already present there.
      const allowedCount=Math.max(1,originalCounts.get(duplicateKey)||0);
      if(count>allowedCount) {
        const duplicate=(catalogManagerDraft[key]||[]).find(entry=>{
          return uniqueKeyFor(entry)===duplicateKey;
        });
        const name=catalogManagerName(duplicate,key);
        const extra=config.kind==="type"?String(duplicate?.internalCard||"").trim():"";
        toast(`Položka „${name}${extra?` · ${extra}`:""}“ už je v seznamu ${config.label.toLocaleLowerCase("cs-CZ")}.`);
        return false;
      }
    }
  }
  return true;
}

function removeCatalogManagerItem(button) {
  if(!catalogManagerDraft) return;
  const key=catalogManagerCategory();
  const index=Number(button.dataset.catalogIndex);
  const entries=catalogManagerDraft[key];
  if(!Number.isInteger(index)||index<0||index>=entries.length) return;
  if(catalogManagerPendingItem?.category===key&&catalogManagerPendingItem.index===index) {
    catalogManagerPendingItem=null;
  } else if(catalogManagerPendingItem?.category===key&&catalogManagerPendingItem.index>index) {
    catalogManagerPendingItem.index--;
  }
  catalogManagerSourceIndexes?.[key]?.splice(index,1);
  if(catalogEditingCategory===key) {
    if(catalogEditingIndex===index) {
      catalogEditingCategory=null;
      catalogEditingIndex=null;
    }
    else if(catalogEditingIndex>index) catalogEditingIndex--;
  }
  entries.splice(index,1);
  renderCatalogManagerCategory();
}

function handleCatalogManagerItemAction(event) {
  const editButton=event.target.closest("[data-catalog-edit]");
  if(editButton) {
    editCatalogManagerItem(editButton);
    return;
  }
  const removeButton=event.target.closest("[data-catalog-remove]");
  if(removeButton) removeCatalogManagerItem(removeButton);
}

function discardCatalogManagerDraft() {
  clearTimeout(catalogSearchTimer);
  catalogSearchTimer=null;
  catalogManagerDraft=null;
  catalogEditingCategory=null;
  catalogEditingIndex=null;
  catalogManagerPendingItem=null;
  catalogManagerSourceIndexes=null;
  catalogManagerOriginalParts=null;
}

const deletedCatalogSuffix=" (smazáno)";

function markedDeletedCatalogValue(value) {
  const text=String(value||"").trim();
  if(!text) return "";
  return text.endsWith(deletedCatalogSuffix)?text:`${text}${deletedCatalogSuffix}`;
}

function addCatalogValueChange(map,oldValue,newValue) {
  const oldText=String(oldValue||"").trim();
  if(!oldText) return;
  const newText=String(newValue||"").trim();
  if(normalizedCatalogKey(oldText)!==normalizedCatalogKey(newText)) {
    map.set(normalizedCatalogKey(oldText),newText||markedDeletedCatalogValue(oldText));
  }
}

function catalogEntriesHaveName(entries,key,name) {
  return entries.some(entry=>normalizedCatalogKey(catalogManagerName(entry,key))===normalizedCatalogKey(name));
}

function buildCatalogReferenceChanges() {
  const changes={
    costCenters:new Map(),
    devices:new Map(),
    racks:new Map(),
    currencies:new Map(),
    units:new Map(),
    supplierNames:new Map(),
    supplierContacts:new Map(),
    types:[]
  };

  for(const key of ["costCenters","devices","racks","currencies","units"]) {
    const original=catalogsData[key]||[];
    const entries=catalogManagerDraft[key]||[];
    const sources=catalogManagerSourceIndexes?.[key]||[];
    const retainedSources=new Set(sources.filter(Number.isInteger));
    const valueChanges=changes[key];

    entries.forEach((entry,index)=>{
      const sourceIndex=sources[index];
      if(!Number.isInteger(sourceIndex)) return;
      addCatalogValueChange(
        valueChanges,
        catalogManagerName(original[sourceIndex],key),
        catalogManagerName(entry,key)
      );
    });

    original.forEach((entry,index)=>{
      if(retainedSources.has(index)) return;
      const oldName=catalogManagerName(entry,key);
      if(oldName&&!catalogEntriesHaveName(entries,key,oldName)&&!valueChanges.has(normalizedCatalogKey(oldName))) {
        valueChanges.set(normalizedCatalogKey(oldName),markedDeletedCatalogValue(oldName));
      }
    });
  }

  const originalTypes=catalogsData.types||[];
  const typeEntries=catalogManagerDraft.types||[];
  const typeSources=catalogManagerSourceIndexes?.types||[];
  const retainedTypeSources=new Set(typeSources.filter(Number.isInteger));
  const typeNameCounts=new Map();
  originalTypes.forEach(item=>{
    const key=normalizedCatalogKey(item?.name);
    typeNameCounts.set(key,(typeNameCounts.get(key)||0)+1);
  });
  typeEntries.forEach((entry,index)=>{
    const sourceIndex=typeSources[index];
    if(!Number.isInteger(sourceIndex)) return;
    const previous=originalTypes[sourceIndex]||{};
    const next=entry||{};
    const oldName=String(previous.name||"").trim();
    const oldCard=String(previous.internalCard||"").trim();
    const newName=String(next.name||"").trim();
    const newCard=String(next.internalCard||"").trim();
    if(normalizedCatalogKey(oldName)!==normalizedCatalogKey(newName)||normalizedCatalogKey(oldCard)!==normalizedCatalogKey(newCard)) {
      changes.types.push({
        oldName,oldCard,newName:newName||markedDeletedCatalogValue(oldName),newCard:newCard||markedDeletedCatalogValue(oldCard),
        deleted:!newName,
        requiresCard:typeNameCounts.get(normalizedCatalogKey(oldName))>1
      });
    }
  });
  originalTypes.forEach((item,index)=>{
    if(retainedTypeSources.has(index)) return;
    const oldName=String(item?.name||"").trim();
    const oldCard=String(item?.internalCard||"").trim();
    const stillExists=typeEntries.some(entry=>
      normalizedCatalogKey(entry?.name)===normalizedCatalogKey(oldName)&&
      normalizedCatalogKey(entry?.internalCard)===normalizedCatalogKey(oldCard)
    );
    if(oldName&&!stillExists) {
      changes.types.push({
        oldName,oldCard,newName:markedDeletedCatalogValue(oldName),
        newCard:markedDeletedCatalogValue(oldCard),deleted:true,
        requiresCard:typeNameCounts.get(normalizedCatalogKey(oldName))>1
      });
    }
  });

  const originalSuppliers=catalogsData.suppliers||[];
  const supplierEntries=catalogManagerDraft.suppliers||[];
  const supplierSources=catalogManagerSourceIndexes?.suppliers||[];
  const retainedSupplierSources=new Set(supplierSources.filter(Number.isInteger));
  const addSupplierContactChange=(supplierName,oldEmail,newEmail)=>{
    const owner=normalizedCatalogKey(supplierName);
    if(!owner||!String(oldEmail||"").trim()) return;
    if(!changes.supplierContacts.has(owner)) changes.supplierContacts.set(owner,new Map());
    changes.supplierContacts.get(owner).set(normalizedCatalogKey(oldEmail),String(newEmail||"").trim()||markedDeletedCatalogValue(oldEmail));
  };
  const contactsOf=supplier=>Array.isArray(supplier?.contacts)
    ?supplier.contacts.map(value=>String(value||"").trim()).filter(Boolean)
    :String(supplier?.contact||"").split(",").map(value=>value.trim()).filter(Boolean);

  supplierEntries.forEach((entry,index)=>{
    const sourceIndex=supplierSources[index];
    if(!Number.isInteger(sourceIndex)) return;
    const previous=originalSuppliers[sourceIndex]||{};
    const oldName=String(previous.name||"").trim();
    const newName=String(entry?.name||"").trim();
    addCatalogValueChange(changes.supplierNames,oldName,newName);
    const oldContacts=contactsOf(previous);
    const newContacts=contactsOf(entry);
    const newKeys=new Set(newContacts.map(normalizedCatalogKey));
    const oldKeys=new Set(oldContacts.map(normalizedCatalogKey));
    const removed=oldContacts.filter(value=>!newKeys.has(normalizedCatalogKey(value)));
    const added=newContacts.filter(value=>!oldKeys.has(normalizedCatalogKey(value)));
    if(removed.length===1&&added.length===1) {
      addSupplierContactChange(oldName,removed[0],added[0]);
    } else {
      removed.forEach(value=>addSupplierContactChange(oldName,value,""));
    }
  });
  originalSuppliers.forEach((supplier,index)=>{
    if(retainedSupplierSources.has(index)) return;
    const oldName=String(supplier?.name||"").trim();
    if(!oldName||catalogEntriesHaveName(supplierEntries,"suppliers",oldName)) return;
    if(!changes.supplierNames.has(normalizedCatalogKey(oldName))) {
      changes.supplierNames.set(normalizedCatalogKey(oldName),markedDeletedCatalogValue(oldName));
    }
    contactsOf(supplier).forEach(email=>addSupplierContactChange(oldName,email,""));
  });

  supplierEntries.forEach(supplier=>{
    const name=String(supplier?.name||"").trim();
    if(!name) return;
    changes.supplierNames.set(normalizedCatalogKey(markedDeletedCatalogValue(name)),name);
    const owners=[name,markedDeletedCatalogValue(name)];
    contactsOf(supplier).forEach(email=>owners.forEach(owner=>{
      addSupplierContactChange(owner,markedDeletedCatalogValue(email),email);
    }));
  });

  return changes;
}

function addRestoredCatalogReferenceChanges(changes) {
  for(const key of ["costCenters","devices","racks","currencies","units"]) {
    (catalogManagerDraft?.[key]||[]).forEach(entry=>{
      const name=catalogManagerName(entry,key);
      if(name) changes[key].set(normalizedCatalogKey(markedDeletedCatalogValue(name)),name);
    });
  }

  const typeEntries=catalogManagerDraft?.types||[];
  const typeNameCounts=new Map();
  typeEntries.forEach(item=>{
    const key=normalizedCatalogKey(item?.name);
    typeNameCounts.set(key,(typeNameCounts.get(key)||0)+1);
  });
  typeEntries.forEach(item=>{
    const name=String(item?.name||"").trim();
    if(!name) return;
    const card=String(item?.internalCard||"").trim();
    changes.types.push({
      oldName:markedDeletedCatalogValue(name),
      oldCard:markedDeletedCatalogValue(card),
      newName:name,
      newCard:card,
      deleted:false,
      requiresCard:typeNameCounts.get(normalizedCatalogKey(name))>1
    });
  });
}

function addMissingRackReferenceChanges(changes) {
  const activeRacks=new Set((catalogManagerDraft?.racks||[])
    .map(entry=>normalizedCatalogKey(catalogManagerName(entry,"racks")))
    .filter(Boolean));
  const addIfMissing=value=>{
    const text=String(value||"").trim();
    const key=normalizedCatalogKey(text);
    if(text&&!text.endsWith(deletedCatalogSuffix)&&!activeRacks.has(key)&&!changes.racks.has(key)) {
      changes.racks.set(key,markedDeletedCatalogValue(text));
    }
  };

  (parts||[]).forEach(part=>{
    (part.locations||[]).forEach(location=>addIfMissing(location.rack));
  });
  (movementRequests||[]).forEach(request=>addIfMissing(request.location?.rack));
}

function catalogValueAfterChange(value,map) {
  const text=String(value??"");
  return map.get(normalizedCatalogKey(text))??text;
}

function catalogRackValueAfterChange(value,rackChanges) {
  const text=String(value??"");
  const exact=rackChanges.get(normalizedCatalogKey(text));
  if(exact!==undefined) return exact;
  if(!text) return text;

  const normalized=normalizedCatalogKey(text);
  if(text.endsWith(deletedCatalogSuffix)) {
    const restoredPrefix=[...rackChanges.keys()]
      .filter(oldRack=>oldRack.endsWith(deletedCatalogSuffix))
      .map(oldRack=>oldRack.slice(0,-deletedCatalogSuffix.length))
      .sort((a,b)=>b.length-a.length)
      .find(oldRack=>{
        if(!normalized.startsWith(oldRack)||normalized.length<=oldRack.length) return false;
        return !/\d/.test(normalized[oldRack.length]);
      });
    if(restoredPrefix) return text.slice(0,-deletedCatalogSuffix.length);
  }
  const changedRack=[...rackChanges.entries()]
    .sort(([a],[b])=>b.length-a.length)
    .find(([oldRack])=>{
      if(!normalized.startsWith(oldRack)||normalized.length===oldRack.length) return false;
      const nextCharacter=normalized[oldRack.length];
      return !/\d/.test(nextCharacter);
    });
  if(!changedRack) return text;

  const [oldRack,nextRack]=changedRack;
  const remainder=text.slice(oldRack.length);
  if(nextRack.endsWith(deletedCatalogSuffix)) return `${text}${deletedCatalogSuffix}`;
  return `${nextRack}${remainder}`;
}

function updateDelimitedCatalogField(part,arrayKey,textKey,map) {
  const oldValues=Array.isArray(part[arrayKey])
    ?part[arrayKey].map(value=>String(value||"").trim()).filter(Boolean)
    :String(part[textKey]||"").split("|").map(value=>value.trim()).filter(Boolean);
  if(!oldValues.length) return false;
  const newValues=oldValues.map(value=>catalogValueAfterChange(value,map));
  if(newValues.every((value,index)=>value===oldValues[index])) return false;
  part[arrayKey]=newValues;
  part[textKey]=newValues.join(" | ");
  return true;
}

function updateSupplierReference(supplier,changes) {
  let changed=false;
  const oldCurrency=String(supplier.currency||"").trim();
  const newCurrency=catalogValueAfterChange(oldCurrency,changes.currencies);
  if(newCurrency!==oldCurrency) { supplier.currency=newCurrency; changed=true; }
  const oldName=String(supplier.name||"").trim();
  const newName=catalogValueAfterChange(oldName,changes.supplierNames);
  if(newName!==oldName) { supplier.name=newName; changed=true; }
  const contactMap=changes.supplierContacts.get(normalizedCatalogKey(oldName));
  if(contactMap&&typeof supplier.contact==="string") {
    const oldContacts=supplier.contact.split(",").map(value=>value.trim());
    const newContacts=oldContacts.map(value=>catalogValueAfterChange(value,contactMap));
    if(newContacts.some((value,index)=>value!==oldContacts[index])) {
      supplier.contact=newContacts.join(", ");
      changed=true;
    }
  }
  if(contactMap&&Array.isArray(supplier.contacts)) {
    const newContacts=supplier.contacts.map(value=>catalogValueAfterChange(value,contactMap));
    if(newContacts.some((value,index)=>value!==supplier.contacts[index])) {
      supplier.contacts=newContacts;
      changed=true;
    }
  }
  return changed;
}

function updatedTypeReference(type,internalCard,changes) {
  const oldType=String(type||"").trim();
  const oldCard=String(internalCard||"").trim();
  for(const typeChange of changes.types) {
    const matchesName=normalizedCatalogKey(oldType)===normalizedCatalogKey(typeChange.oldName);
    const matchesCard=normalizedCatalogKey(oldCard)===normalizedCatalogKey(typeChange.oldCard);
    if(!matchesName||(typeChange.requiresCard&&!matchesCard)) continue;
    return {
      type:typeChange.newName,
      internalCard:matchesCard?typeChange.newCard:oldCard
    };
  }
  return {type:oldType,internalCard:oldCard};
}

function updatePartFromCatalogChanges(part,changes) {
  let changed=false;
  changed=updateDelimitedCatalogField(part,"costCenters","costCenter",changes.costCenters)||changed;
  changed=updateDelimitedCatalogField(part,"machines","machine",changes.devices)||changed;
  const oldUnit=String(part.unit||"").trim();
  const newUnit=catalogValueAfterChange(oldUnit,changes.units);
  if(newUnit!==oldUnit) { part.unit=newUnit; changed=true; }

  const updatedType=updatedTypeReference(part.type,part.internalCard,changes);
  if(updatedType.type!==String(part.type||"").trim()) { part.type=updatedType.type; changed=true; }
  if(updatedType.internalCard!==String(part.internalCard||"").trim()) { part.internalCard=updatedType.internalCard; changed=true; }

  if(Array.isArray(part.suppliers)) {
    part.suppliers.forEach(supplier=>{ changed=updateSupplierReference(supplier,changes)||changed; });
  }
  if(typeof part.supplier==="string") {
    const next=catalogValueAfterChange(part.supplier,changes.supplierNames);
    if(next!==part.supplier) { part.supplier=next; changed=true; }
  }

  if(Array.isArray(part.locations)) {
    part.locations.forEach(location=>{
      const oldRack=String(location.rack||"").trim();
      const newRack=catalogRackValueAfterChange(oldRack,changes.racks);
      if(newRack!==oldRack) { location.rack=newRack; changed=true; }
      const oldUnit=String(location.unit||"").trim();
      const newUnit=catalogValueAfterChange(oldUnit,changes.units);
      if(newUnit!==oldUnit) { location.unit=newUnit; changed=true; }
    });
  }
  return changed;
}

function updateOrderReference(item,changes,oldParts,nextParts) {
  const next=JSON.parse(JSON.stringify(item));
  if(typeof next.supplier==="string") next.supplier=catalogValueAfterChange(next.supplier,changes.supplierNames);
  if(typeof next.currency==="string") next.currency=catalogValueAfterChange(next.currency,changes.currencies);
  if(typeof next.unit==="string") next.unit=catalogValueAfterChange(next.unit,changes.units);
  if(Array.isArray(next.suppliers)) next.suppliers.forEach(supplier=>updateSupplierReference(supplier,changes));
  const oldPart=oldParts.find(part=>part.id===next.partId);
  const updatedPart=nextParts.find(part=>part.id===next.partId);
  if(oldPart&&updatedPart&&String(next.internalCard||"").trim()===String(oldPart.internalCard||"").trim()) {
    next.internalCard=updatedPart.internalCard||"";
  }
  return next;
}

function updateMovementRequestReference(request,changes,oldParts,nextParts) {
  const next=JSON.parse(JSON.stringify(request));
  if(typeof next.currency==="string") next.currency=catalogValueAfterChange(next.currency,changes.currencies);
  if(typeof next.unit==="string") next.unit=catalogValueAfterChange(next.unit,changes.units);
  if(next.location&&typeof next.location==="object") {
    next.location.rack=catalogRackValueAfterChange(next.location.rack||"",changes.racks);
    if(typeof next.location.unit==="string") next.location.unit=catalogValueAfterChange(next.location.unit,changes.units);
  }
  if(typeof next.supplier==="string") next.supplier=catalogValueAfterChange(next.supplier,changes.supplierNames);
  if(Array.isArray(next.suppliers)) next.suppliers.forEach(supplier=>updateSupplierReference(supplier,changes));
  const oldPart=oldParts.find(part=>part.id===next.partId);
  const updatedPart=nextParts.find(part=>part.id===next.partId);
  if(oldPart&&updatedPart&&String(next.internalCard||"").trim()===String(oldPart.internalCard||"").trim()) {
    next.internalCard=updatedPart.internalCard||"";
  }
  return next;
}

function updateHistoryLocationText(value,rackChanges) {
  if(typeof value!=="string"||!value) return value;
  return value.split("|").map(locationText=>{
    const location=locationText.trim();
    const updated=catalogRackValueAfterChange(location,rackChanges);
    if(updated===location) return locationText;
    return locationText.replace(location,updated);
  }).join("|");
}

function updateHistoryReference(item,changes) {
  const next=JSON.parse(JSON.stringify(item));
  if(typeof next.currency==="string") next.currency=catalogValueAfterChange(next.currency,changes.currencies);
  if(typeof next.unit==="string") next.unit=catalogValueAfterChange(next.unit,changes.units);
  if(typeof next.location==="string") next.location=updateHistoryLocationText(next.location,changes.racks);
  else if(next.location&&typeof next.location==="object") {
    next.location.rack=catalogValueAfterChange(next.location.rack||"",changes.racks);
    if(typeof next.location.unit==="string") next.location.unit=catalogValueAfterChange(next.location.unit,changes.units);
  }
  return next;
}

function refreshPartCatalogSelects(changes=null) {
  if($("partDialog")?.open) {
    let costCenters=partCostCenterSelection();
    let machines=partMachineSelection();
    let type=selectedPartType();
    let internalCard=$("partCard").value;
    if(changes) {
      costCenters=costCenters.map(value=>catalogValueAfterChange(value,changes.costCenters));
      machines=machines.map(value=>catalogValueAfterChange(value,changes.devices));
      const updatedType=updatedTypeReference(type,internalCard,changes);
      type=updatedType.type;
      internalCard=updatedType.internalCard;
      $("partCard").value=internalCard;
    }
    const selection={
      costCenters,
      machines,
      type,
      internalCard
    };
    populatePartCatalogFields(selection);
    document.querySelectorAll("#suppliers [data-supplier-name]").forEach(select=>{
      const row=select.closest(".supplier-row");
      const supplier={
        name:select.value,
        contact:row?.querySelector("[data-supplier-contact]")?.value||""
      };
      if(changes) updateSupplierReference(supplier,changes);
      populateSupplierNameSelect(select,supplier.name);
      const contactInput=row?.querySelector("[data-supplier-contact]");
      if(contactInput) contactInput.value=supplier.contact;
      const currencySelect=row?.querySelector("[data-supplier-currency]");
      if(currencySelect) {
        const currency=changes
          ?catalogValueAfterChange(currencySelect.value,changes.currencies)
          :currencySelect.value;
        populateSupplierCurrencySelect(currencySelect,currency);
      }
    });
    document.querySelectorAll("#partLocations [data-location-rack]").forEach(select=>{
      const rack=changes?catalogValueAfterChange(select.value,changes.racks):select.value;
      populatePartLocationRackSelect(select,rack);
    });
    document.querySelectorAll("#partLocations [data-location-unit]").forEach(select=>{
      const unit=changes?catalogValueAfterChange(select.value,changes.units):select.value;
      populatePartUnitSelect(select,unit);
    });
    refreshPartOrderSupplierOptions();
  }
}

async function saveCatalogManager() {
  if(!catalogManagerDraft) return;
  if(!validateCatalogManagerDraft()) return;
  const nextCatalogs=JSON.stringify(catalogManagerDraft);
  const catalogsChanged=nextCatalogs!==JSON.stringify(catalogsData);
  const changes=buildCatalogReferenceChanges();
  addRestoredCatalogReferenceChanges(changes);
  addMissingRackReferenceChanges(changes);
  const sourceParts=catalogManagerOriginalParts||parts;
  const projectedSourceParts=JSON.parse(JSON.stringify(sourceParts));
  projectedSourceParts.forEach(part=>updatePartFromCatalogChanges(part,changes));
  const nextParts=JSON.parse(JSON.stringify(parts));
  nextParts.forEach(part=>updatePartFromCatalogChanges(part,changes));
  const partsChanged=JSON.stringify(nextParts)!==JSON.stringify(parts);
  const hasSupplierReferences=changes.supplierNames.size||changes.supplierContacts.size;
  const hasCurrencyReferences=changes.currencies.size>0;
  const hasUnitReferences=changes.units.size>0;
  const hasOrderReferences=hasSupplierReferences||hasCurrencyReferences||hasUnitReferences||changes.types.some(change=>change.oldCard!==change.newCard);
  const hasRequestReferences=hasOrderReferences||changes.racks.size>0;
  const nextHistory=changes.racks.size||hasCurrencyReferences||hasUnitReferences
    ?historyItems.map(item=>updateHistoryReference(item,changes))
    :historyItems;
  const historyChanged=JSON.stringify(nextHistory)!==JSON.stringify(historyItems);
  if(!catalogsChanged&&!partsChanged&&!hasSupplierReferences&&!hasOrderReferences&&!hasRequestReferences&&!historyChanged) {
    $("catalogManagerDialog").close();
    return;
  }
  const catalogContent=JSON.stringify(catalogManagerDraft,null,2);
  const savedPaths=[];
  const button=$("saveCatalogManager");
  try {
    await withButtonLoading(button,"Ukládám…",async()=>{
      setState(partsChanged?"Aktualizuji karty a ukládám seznamy na GitHub…":"Ukládám seznamy na GitHub…");
      await enqueueCommit(async()=>{
        if(partsChanged) {
          fileState.data=await writeFile("data.json",JSON.stringify({parts:nextParts},null,2),fileState.data);
          parts=nextParts;
          savedPaths.push("data.json");
        }
        if(hasOrderReferences) {
          const written=await saveOrdersNow(item=>updateOrderReference(item,changes,sourceParts,projectedSourceParts));
          if(written) savedPaths.push("orders.json");
        }
        if(hasRequestReferences) {
          const before=JSON.stringify(movementRequests);
          await saveMovementRequestsNow(items=>items.map(item=>
            updateMovementRequestReference(item,changes,sourceParts,projectedSourceParts)
          ));
          if(JSON.stringify(movementRequests)!==before) savedPaths.push("movement-requests.json");
        }
        if(historyChanged) {
          fileState.history=await writeFile("history.json",JSON.stringify({items:nextHistory},null,2),fileState.history);
          historyItems=nextHistory;
          savedPaths.push("history.json");
        }
        if(catalogsChanged) {
          fileState.catalogs=await writeFile("catalogs.json",catalogContent,fileState.catalogs);
          catalogsData=JSON.parse(catalogContent);
          savedPaths.push("catalogs.json");
        }
      });
      refreshPartCatalogSelects(changes);
      render();
      if(historyChanged&&typeof renderHistory==="function") renderHistory();
      if(typeof renderNotifications==="function") renderNotifications();
      updateUserSettings();
      setState(`GitHub · ${roleLabel(currentRole)}`);
      toast(partsChanged||historyChanged||hasOrderReferences||hasRequestReferences
        ?"Seznamy i jejich použité hodnoty byly uloženy."
        :"Seznamy byly uloženy.");
      $("catalogManagerDialog").close();
    });
  } catch(error) {
    setState(`GitHub · ${roleLabel(currentRole)}`);
    const progress=savedPaths.length?` Zapsáno: ${savedPaths.join(", ")}. Stiskni Uložit znovu pro dokončení.`:"";
    toast(`Seznamy se nepodařilo kompletně uložit. ${error.message}${progress}`);
  }
}
