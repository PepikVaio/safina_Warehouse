// DETAIL NÁHRADNÍHO DÍLU
// =========================================================

let detailReturnToScanner=false;
let detailInfoResizeObserver=null;
let detailInfoResizeListenerAdded=false;

function syncDetailImageHeight() {
  const image=$("detailImage");
  const info=$("detailInfo");
  if(!image||!info) return;
  if(image.classList.contains("hidden")) {
    image.style.height="";
    return;
  }
  const height=Math.ceil(info.getBoundingClientRect().height);
  if(height>0) image.style.height=`${height}px`;
}

function observeDetailInfoHeight() {
  const info=$("detailInfo");
  if(!info) return;
  if("ResizeObserver" in window) {
    if(!detailInfoResizeObserver) detailInfoResizeObserver=new ResizeObserver(syncDetailImageHeight);
    detailInfoResizeObserver.disconnect();
    detailInfoResizeObserver.observe(info);
  } else if(!detailInfoResizeListenerAdded) {
    window.addEventListener("resize",syncDetailImageHeight);
    detailInfoResizeListenerAdded=true;
  }
  requestAnimationFrame(syncDetailImageHeight);
}

function closeDetailDialog() {
  selectedNotificationMovementRequestId=null;
  $("detailDialog")?.close();
  reopenNotificationsAfterDetail();
}

function reopenNotificationsAfterDetail() {
  if(!returnToNotificationsAfterDetail) return;
  returnToNotificationsAfterDetail=false;
  selectedNotificationMovementRequestId=null;
  requestAnimationFrame(()=>{
    const notifications=$("notificationsDialog");
    if(!notifications) return;
    openDialog(notifications);
    renderNotifications();
  });
}

function reopenNotificationsAfterPartEdit() {
  notificationRequestToApproveOnPartSave=null;
  if(!returnToNotificationsAfterPartEdit) return;
  returnToNotificationsAfterPartEdit=false;
  requestAnimationFrame(()=>{
    const notifications=$("notificationsDialog");
    if(!notifications) return;
    openDialog(notifications);
    renderNotifications();
  });
}

function showDetail(id,returnToScanner=false) {
  if(!hasActiveAccess()) return;

  const p=parts.find(x=>x.id===id);

  if(!p) return;

  currentDetailId=id;
  detailReturnToScanner=returnToScanner;

  $("detailTitle").textContent=p.name;

  const qty=total(p);
  const min=Number(p.minimumQty)||0;
  const reader=isReader();
  const setDetailText=(id,value)=>{
    const element=$(id);
    if(element) element.textContent=value||"—";
  };

  setDetailText("detailPartId",p.id);
  setDetailText("detailTotal",`${qty} ${partUnit(p)}`);
  setDetailText("detailMinimum",min?`${min} ${partUnit(p)}`:"—");
  setDetailText("detailInternalCard",p.internalCard);
  setDetailText("detailCostCenter",p.costCenter);
  setDetailText("detailMachine",p.machine);
  const detailNote=$("detailNoteText");
  if(detailNote) detailNote.textContent=String(p.note||"").trim()||"Zatím bez poznámky.";

  $("detailTotalRow").classList.toggle("hidden",reader);
  $("detailLocationsSection").classList.toggle("hidden",reader);

  const imageElement=$("detailImage");
  imageElement.alt=p.name||"";
  imageElement.classList.toggle("hidden",!p.image);
  imageElement.removeAttribute("src");

  const suppliersElement=$("detailSuppliers");
  const noSuppliers=$("detailNoSuppliers");
  suppliersElement.querySelectorAll("tr[data-detail-supplier]").forEach(row=>row.remove());
  const suppliers=p.suppliers||[];
  noSuppliers.classList.toggle("hidden",suppliers.length>0);
  if(suppliers.length) {
    const supplierColumns=keyedTableColumns(suppliersElement.closest("table"));
    suppliers.forEach(supplier=>{
      const row=$("detailSupplierTemplate").content.firstElementChild.cloneNode(true);
      const cells=new Map([...row.children].map(cell=>[cell.dataset.column,cell]));
      cells.get("supplier").textContent=supplier.name||"—";
      cells.get("partNumber").textContent=supplier.partNumber||p.partNumber||"—";
      cells.get("price").textContent=supplier.price
        ? [supplier.price,supplier.currency].filter(Boolean).join(" ")
        : "—";
      supplierColumns.forEach(column=>{
        const cell=cells.get(column);
        if(cell) row.append(cell);
      });
      suppliersElement.append(row);
    });
  }

  const locationsElement=$("detailLocations");
  locationsElement.querySelectorAll("tr[data-detail-location]").forEach(row=>row.remove());
  const locationRows=p.locations||[];
  const noLocations=$("detailNoLocations");
  noLocations.classList.toggle("hidden",locationRows.length>0);
  if(!reader&&locationRows.length) {
    const locationColumns=keyedTableColumns(locationsElement.closest("table"));
    locationRows.forEach(location=>{
      const row=$("detailLocationTemplate").content.firstElementChild.cloneNode(true);
      const cells=new Map([...row.children].map(cell=>[cell.dataset.column,cell]));
      cells.get("location").textContent=formatLocation(location)||"—";
      cells.get("qty").textContent=`${Number(location.qty)||0} ${location.unit||partUnit(p)}`;
      cells.get("date").textContent=dateText(location.stockedAt);
      locationColumns.forEach(column=>{
        const cell=cells.get(column);
        if(cell) row.append(cell);
      });
      locationsElement.append(row);
    });
  }

  $("detailEdit").classList.toggle("hidden",!isWriter());
  $("detailEdit").disabled=!isWriter();
  $("detailStockIn").classList.toggle("hidden",!canRequestMovement());
  $("detailStockOut").classList.toggle("hidden",!canRequestMovement());
  $("detailStockIn").disabled=!canRequestMovement();
  $("detailStockOut").disabled=!canRequestMovement();

  openDialog($("detailDialog"));
  observeDetailInfoHeight();

  if(p.image) {
    githubImageData(p.image).then(src=>{
      if(currentDetailId===id&&imageElement.isConnected) imageElement.src=src;
    }).catch(()=>{});
  }
}


function addToWishlist() {
  if(!hasActiveAccess()) {
    openSettings();
    return;
  }

  const p=parts.find(item=>item.id===currentDetailId);
  if(!p) {
    toast("Položka nebyla nalezena.");
    return;
  }

  const locations=(p.locations||[]).map(item=>({
    rack:item.rack||"",
    box:item.box||"",
    qty:Number(item.qty)||0
  }));

  const user=`${currentUser.firstName} ${currentUser.lastName}`;
  const requestDate=wishlistDateKey(new Date());
  const alreadyRequestedToday=wishlistItems.some(item=>
    item.partId===p.id&&
    item.user===user&&
    wishlistDateKey(item.at)===requestDate
  );

  if(!alreadyRequestedToday) {
    wishlistItems=[...wishlistItems,{
      id:crypto.randomUUID?.()||`W-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      at:new Date().toISOString(),
      user,
      partId:p.id,
      partName:p.name,
      totalQty:total(p),
      locations
    }];

    renderWishlist();
    queueWishlistSave();
  }
  $("detailDialog").close();

  const returnToScanner=detailReturnToScanner;
  detailReturnToScanner=false;

  if(returnToScanner) {
    void openQrScanner(alreadyRequestedToday
      ? "Tento uživatel už dnes o doplnění požádal. Namiř kameru na další QR kód."
      : "Požadavek přidán. Namiř kameru na další QR kód.");
  } else {
    toast(alreadyRequestedToday
      ? "Tento díl už dnes ve Wishlistu máte."
      : "Požadavek přidán do Wishlistu.");
  }
}


