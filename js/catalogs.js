// SPRÁVA SEZNAMŮ KATALOGU
// =========================================================

let catalogManagerDraft=null;
let catalogEditingCategory=null;
let catalogEditingIndex=null;
let catalogSearchTimer=null;

const CATALOG_MANAGER_CATEGORIES={
  costCenters:{label:"Střediska",nameLabel:"Středisko",namePlaceholder:"Číslo střediska",kind:"text"},
  devices:{label:"Zařízení",nameLabel:"Zařízení",namePlaceholder:"Název zařízení",kind:"device"},
  types:{label:"Typy",nameLabel:"Typ",namePlaceholder:"Název typu",extraLabel:"Interní karta",extraPlaceholder:"Interní karta",kind:"type"},
  suppliers:{label:"Dodavatelé",nameLabel:"Dodavatel",namePlaceholder:"Název dodavatele",extraLabel:"Kontakt",extraPlaceholder:"Kontakty oddělené čárkou",kind:"supplier"},
  racks:{label:"Regály",nameLabel:"Regál",namePlaceholder:"Název regálu",kind:"text"}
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

function renderCatalogManagerCategory(resetInputs=false) {
  const key=catalogManagerCategory();
  const config=CATALOG_MANAGER_CATEGORIES[key];
  const list=$("catalogManagerItems");
  const template=$("catalogManagerRowTemplate");
  const entries=catalogManagerDraft?.[key];
  if(!config||!list||!template) return;

  $("catalogItemName").placeholder=config.namePlaceholder;
  $("catalogItemName").setAttribute("aria-label",config.nameLabel);
  $("catalogItemName").closest(".field").querySelector("span").textContent=config.nameLabel;
  const extraField=$("catalogItemExtraField");
  extraField.classList.toggle("hidden",!config.extraLabel);
  if(config.extraLabel) {
    $("catalogItemExtra").placeholder=config.extraPlaceholder;
    $("catalogItemExtra").setAttribute("aria-label",config.extraLabel);
    extraField.querySelector("span").textContent=config.extraLabel;
  }
  if(resetInputs) {
    $("catalogItemName").value="";
    $("catalogItemExtra").value="";
  }

  list.replaceChildren();
  const search=normalizedCatalogKey($("catalogSearch")?.value||"");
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
    nameInput.hidden=!editing;
    nameInput.dataset.catalogIndex=String(index);
    const detailElement=row.querySelector("[data-catalog-item-detail]");
    detailElement.textContent=detail;
    detailElement.hidden=!detail||editing;
    const extraInput=row.querySelector('[data-catalog-edit-field="extra"]');
    extraInput.value=detail;
    extraInput.hidden=!editing||!config.extraLabel;
    extraInput.dataset.catalogIndex=String(index);
    row.querySelector("[data-catalog-remove]").dataset.catalogIndex=String(index);
    row.querySelector("[data-catalog-edit]").dataset.catalogIndex=String(index);
    if(search&&!normalizedCatalogKey(`${name} ${detail}`).includes(search)) return;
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
  catalogSearchTimer=setTimeout(()=>renderCatalogManagerCategory(false),300);
}

function openCatalogManager() {
  catalogEditingCategory=null;
  catalogEditingIndex=null;
  catalogManagerDraft=JSON.parse(JSON.stringify(catalogsData||{}));
  for(const key of Object.keys(CATALOG_MANAGER_CATEGORIES)) {
    if(!Array.isArray(catalogManagerDraft[key])) catalogManagerDraft[key]=[];
  }
  $("catalogCategory").value="costCenters";
  $("catalogSearch").value="";
  renderCatalogManagerCategory(true);
  openDialog($("catalogManagerDialog"));
}

function addCatalogManagerItem() {
  if(!catalogManagerDraft) return;
  const key=catalogManagerCategory();
  const config=CATALOG_MANAGER_CATEGORIES[key];
  const name=$("catalogItemName").value.trim();
  const extra=$("catalogItemExtra").value.trim();
  if(!name) {
    $("catalogItemName").focus();
    toast(`Zadej ${config.nameLabel.toLocaleLowerCase("cs-CZ")}.`);
    return;
  }

  const normalizedName=normalizedCatalogKey(name);
  const duplicate=catalogManagerDraft[key].some(entry=>{
    if(normalizedCatalogKey(catalogManagerName(entry,key))!==normalizedName) return false;
    if(config.kind==="type") return normalizedCatalogKey(entry?.internalCard||"")===normalizedCatalogKey(extra);
    return true;
  });
  if(duplicate) {
    toast("Tato položka už v seznamu je.");
    return;
  }

  const entry=catalogManagerEntry(config,name,extra);
  catalogManagerDraft[key].push(entry);
  $("catalogSearch").value="";
  renderCatalogManagerCategory(true);
  $("catalogItemName").focus();
}

function catalogManagerEntry(config,name,extra) {
  if(config.kind==="type") return {name,internalCard:extra};
  if(config.kind==="supplier") {
    return {name,contacts:[...new Set(extra.split(",").map(value=>value.trim()).filter(Boolean))]};
  }
  if(config.kind==="device") return {name};
  return name;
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
    renderCatalogManagerCategory(false);
    return;
  }
  catalogEditingCategory=key;
  catalogEditingIndex=index;
  renderCatalogManagerCategory(false);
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
        toast("Seznam obsahuje duplicitní položku.");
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
  if(catalogEditingCategory===key) {
    if(catalogEditingIndex===index) {
      catalogEditingCategory=null;
      catalogEditingIndex=null;
    }
    else if(catalogEditingIndex>index) catalogEditingIndex--;
  }
  entries.splice(index,1);
  renderCatalogManagerCategory(false);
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
