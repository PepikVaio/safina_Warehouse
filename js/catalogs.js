// SPRÁVA SEZNAMŮ KATALOGU
// =========================================================

let catalogManagerDraft=null;
let catalogEditingCategory=null;
let catalogEditingIndex=null;
let catalogManagerPendingItem=null;
let catalogSearchTimer=null;

const CATALOG_MANAGER_CATEGORIES={
  costCenters:{label:"Střediska",kind:"text"},
  devices:{label:"Zařízení",kind:"device"},
  types:{label:"Typy",kind:"type"},
  suppliers:{label:"Dodavatelé",kind:"supplier"},
  racks:{label:"Regály",kind:"text"}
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

function renderCatalogManagerCategory() {
  const key=catalogManagerCategory();
  const config=CATALOG_MANAGER_CATEGORIES[key];
  const list=$("catalogManagerItems");
  const template=$("catalogManagerRowTemplate");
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
  for(const key of Object.keys(CATALOG_MANAGER_CATEGORIES)) {
    if(!Array.isArray(catalogManagerDraft[key])) catalogManagerDraft[key]=[];
  }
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
    for(const entry of catalogsData[key]||[]) {
      const name=catalogManagerName(entry,key);
      const extra=config.kind==="type"?String(entry?.internalCard||""):"";
      const duplicateKey=`${normalizedCatalogKey(name)}\u0000${normalizedCatalogKey(extra)}`;
      originalCounts.set(duplicateKey,(originalCounts.get(duplicateKey)||0)+1);
    }
    for(const entry of catalogManagerDraft[key]||[]) {
      const name=catalogManagerName(entry,key);
      if(!name) {
        toast(`Každá položka v seznamu ${config.label.toLocaleLowerCase("cs-CZ")} musí mít název.`);
        return false;
      }
      const extra=config.kind==="type"?String(entry?.internalCard||""):"";
      const uniqueKey=`${normalizedCatalogKey(name)}\u0000${normalizedCatalogKey(extra)}`;
      draftCounts.set(uniqueKey,(draftCounts.get(uniqueKey)||0)+1);
    }
    for(const [duplicateKey,count] of draftCounts) {
      if(count>(originalCounts.get(duplicateKey)||0)) {
        const duplicate=(catalogManagerDraft[key]||[]).find(entry=>{
          const name=catalogManagerName(entry,key);
          const extra=config.kind==="type"?String(entry?.internalCard||""):"";
          return `${normalizedCatalogKey(name)}\u0000${normalizedCatalogKey(extra)}`===duplicateKey;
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
}

function refreshPartCatalogSelects() {
  if($("partDialog")?.open) {
    const selection={
      costCenters:partCostCenterSelection(),
      machines:partMachineSelection(),
      type:selectedPartType(),
      internalCard:$("partCard").value
    };
    populatePartCatalogFields(selection);
    document.querySelectorAll("#suppliers [data-supplier-name]").forEach(select=>{
      populateSupplierNameSelect(select,select.value);
    });
    document.querySelectorAll("#partLocations [data-location-rack]").forEach(select=>{
      populatePartLocationRackSelect(select,select.value);
    });
    refreshPartOrderSupplierOptions();
  }
}

async function saveCatalogManager() {
  if(!catalogManagerDraft) return;
  if(!validateCatalogManagerDraft()) return;
  const next=JSON.stringify(catalogManagerDraft);
  if(next===JSON.stringify(catalogsData)) {
    $("catalogManagerDialog").close();
    return;
  }

  const button=$("saveCatalogManager");
  try {
    await withButtonLoading(button,"Ukládám…",async()=>{
      setState("Ukládám seznamy na GitHub…");
      const content=JSON.stringify(catalogManagerDraft,null,2);
      const sha=await enqueueCommit(()=>writeFile("catalogs.json",content,fileState.catalogs));
      fileState.catalogs=sha;
      catalogsData=JSON.parse(content);
      refreshPartCatalogSelects();
      setState(`GitHub · ${roleLabel(currentRole)}`);
      toast("Seznamy byly uloženy.");
      $("catalogManagerDialog").close();
    });
  } catch(error) {
    setState(`GitHub · ${roleLabel(currentRole)}`);
    toast(`Seznamy se nepodařilo uložit. ${error.message}`);
  }
}
