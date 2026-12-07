// DETAIL NÁHRADNÍHO DÍLU
// =========================================================

let detailReturnToScanner=false;
let detailInfoResizeObserver=null;
let detailInfoResizeListenerAdded=false;
let detailImagePreviewSource="";
let detailImageLoadPromise=null;
let detailImageZoomEventsBound=false;
const detailImageZoom={
  scale:1,
  x:0,
  y:0,
  pointers:new Map(),
  gesture:null,
  lastTapAt:0,
  lastTapMoved:false
};

function renderDetailImageZoom() {
  const image=$("detailImageFull");
  if(!image) return;
  const maxX=image.clientWidth*(detailImageZoom.scale-1)/2;
  const maxY=image.clientHeight*(detailImageZoom.scale-1)/2;
  detailImageZoom.x=Math.max(-maxX,Math.min(maxX,detailImageZoom.x));
  detailImageZoom.y=Math.max(-maxY,Math.min(maxY,detailImageZoom.y));
  image.style.transform=`translate3d(${detailImageZoom.x}px,${detailImageZoom.y}px,0) scale(${detailImageZoom.scale})`;
  image.classList.toggle("is-zoomed",detailImageZoom.scale>1);
}

function setDetailImageZoom(scale,x=detailImageZoom.x,y=detailImageZoom.y) {
  detailImageZoom.scale=Math.max(1,Math.min(4,scale));
  detailImageZoom.x=detailImageZoom.scale===1?0:x;
  detailImageZoom.y=detailImageZoom.scale===1?0:y;
  renderDetailImageZoom();
}

function resetDetailImageZoom() {
  detailImageZoom.scale=1;
  detailImageZoom.x=0;
  detailImageZoom.y=0;
  detailImageZoom.pointers.clear();
  detailImageZoom.gesture=null;
  renderDetailImageZoom();
}

function bindDetailImageZoom() {
  const image=$("detailImageFull");
  const dialog=$("detailImageDialog");
  if(!image||!dialog||detailImageZoomEventsBound) return;
  detailImageZoomEventsBound=true;

  const pointCenter=points=>({
    x:(points[0].x+points[1].x)/2,
    y:(points[0].y+points[1].y)/2
  });
  const pointDistance=points=>Math.hypot(points[1].x-points[0].x,points[1].y-points[0].y);

  image.addEventListener("pointerdown",event=>{
    if(event.pointerType==="mouse"&&event.button!==0) return;
    image.setPointerCapture(event.pointerId);
    detailImageZoom.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    detailImageZoom.lastTapMoved=false;
    if(detailImageZoom.pointers.size===2) {
      const points=[...detailImageZoom.pointers.values()];
      detailImageZoom.gesture={
        type:"pinch",
        distance:pointDistance(points),
        center:pointCenter(points),
        scale:detailImageZoom.scale,
        x:detailImageZoom.x,
        y:detailImageZoom.y
      };
    } else if(detailImageZoom.pointers.size===1&&detailImageZoom.scale>1) {
      detailImageZoom.gesture={
        type:"pan",
        point:{x:event.clientX,y:event.clientY},
        x:detailImageZoom.x,
        y:detailImageZoom.y
      };
    }
  });

  image.addEventListener("pointermove",event=>{
    if(!detailImageZoom.pointers.has(event.pointerId)) return;
    detailImageZoom.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const gesture=detailImageZoom.gesture;
    if(!gesture) return;
    detailImageZoom.lastTapMoved=true;
    if(gesture.type==="pinch"&&detailImageZoom.pointers.size===2) {
      const points=[...detailImageZoom.pointers.values()];
      const center=pointCenter(points);
      const scale=gesture.scale*pointDistance(points)/Math.max(1,gesture.distance);
      setDetailImageZoom(scale,gesture.x+center.x-gesture.center.x,gesture.y+center.y-gesture.center.y);
    } else if(gesture.type==="pan"&&detailImageZoom.pointers.size===1) {
      setDetailImageZoom(
        detailImageZoom.scale,
        gesture.x+event.clientX-gesture.point.x,
        gesture.y+event.clientY-gesture.point.y
      );
    }
  });

  const finishPointer=event=>{
    const wasSingleTap=detailImageZoom.pointers.size===1&&!detailImageZoom.lastTapMoved;
    detailImageZoom.pointers.delete(event.pointerId);
    if(detailImageZoom.pointers.size===1&&detailImageZoom.scale>1) {
      const [[,point]]=detailImageZoom.pointers;
      detailImageZoom.gesture={type:"pan",point:{...point},x:detailImageZoom.x,y:detailImageZoom.y};
    } else {
      detailImageZoom.gesture=null;
    }
    if(wasSingleTap&&event.pointerType==="touch") {
      const now=Date.now();
      if(now-detailImageZoom.lastTapAt<320) {
        const zoomingIn=detailImageZoom.scale===1;
        const nextScale=zoomingIn?2.5:1;
        const rect=image.getBoundingClientRect();
        const x=zoomingIn?(rect.left+rect.width/2-event.clientX)*(nextScale-1):0;
        const y=zoomingIn?(rect.top+rect.height/2-event.clientY)*(nextScale-1):0;
        setDetailImageZoom(nextScale,x,y);
        detailImageZoom.lastTapAt=0;
      } else {
        detailImageZoom.lastTapAt=now;
      }
    }
  };
  image.addEventListener("pointerup",finishPointer);
  image.addEventListener("pointercancel",finishPointer);
  image.addEventListener("lostpointercapture",finishPointer);
  image.addEventListener("dblclick",event=>{
    event.preventDefault();
    setDetailImageZoom(detailImageZoom.scale===1?2.5:1,0,0);
  });
  image.addEventListener("wheel",event=>{
    event.preventDefault();
    setDetailImageZoom(detailImageZoom.scale*(event.deltaY<0?1.15:1/1.15));
  },{passive:false});
  dialog.addEventListener("close",resetDetailImageZoom);
}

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

function createDetailTableRow(table,marker) {
  const row=document.createElement("tr");
  row.setAttribute(`data-${marker}`,"");
  const cells=new Map();
  keyedTableColumns(table).forEach(column=>{
    const cell=document.createElement("td");
    cell.dataset.column=column;
    cells.set(column,cell);
    row.append(cell);
  });
  return {row,cells};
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
  const setDetailText=(id,value)=>{
    const element=$(id);
    if(element) element.textContent=value||"—";
  };

  setDetailText("detailPartId",p.id);
  setDetailText("detailTotal",`${qty} ${partUnit(p)}`);
  setDetailText("detailMinimum",min?`${min} ${partUnit(p)}`:"—");
  setDetailText("detailInternalCard",p.internalCard);
  setDetailText("detailCostCenter",Array.isArray(p.costCenters)&&p.costCenters.length?p.costCenters.join(" | "):p.costCenter);
  setDetailText("detailMachine",Array.isArray(p.machines)&&p.machines.length?p.machines.join(" | "):p.machine);
  setDetailText("detailType",p.type);
  const detailNote=$("detailNoteText");
  if(detailNote) {
    const emptyText=detailNote.dataset.emptyText??detailNote.textContent;
    detailNote.dataset.emptyText=emptyText;
    const noteText=String(p.note||"").trim()||emptyText;
    detailNote.replaceChildren();
    noteText.replace(/\r\n?/g,"\n").split("\n").forEach(line=>{
      const lineElement=document.createElement("div");
      lineElement.className="detail-note-line";
      if(line.trim()) {
        lineElement.textContent=line;
      } else {
        lineElement.classList.add("detail-note-line--blank");
        lineElement.setAttribute("aria-hidden","true");
      }
      detailNote.append(lineElement);
    });
  }
  const tagsElement=$("detailTags");
  if(tagsElement) {
    const tags=partTags(p).sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
    const emptyTags=tagsElement.querySelector("[data-empty-tags]");
    tagsElement.querySelectorAll(".detail-tag").forEach(chip=>chip.remove());
    emptyTags?.classList.toggle("hidden",tags.length>0);
    tags.forEach(tag=>{
      const chip=document.createElement("span");
      chip.className="detail-tag";
      chip.textContent=tag;
      tagsElement.append(chip);
    });
  }

  const imageElement=$("detailImage");
  detailImagePreviewSource="";
  detailImageLoadPromise=null;
  imageElement.alt=p.image?(p.name||""):"Obrázek není k dispozici";
  imageElement.classList.remove("hidden");
  imageElement.classList.toggle("detail-image--zoomable",Boolean(p.image));
  imageElement.tabIndex=p.image?0:-1;
  imageElement.setAttribute("role",p.image?"button":"img");
  imageElement.src="assets/images/no-image.svg";

  const suppliersElement=$("detailSuppliers");
  const noSuppliers=$("detailNoSuppliers");
  suppliersElement.querySelectorAll("tr[data-detail-supplier]").forEach(row=>row.remove());
  const suppliers=p.suppliers||[];
  noSuppliers.classList.toggle("hidden",suppliers.length>0);
  if(suppliers.length) {
    const supplierColumns=keyedTableColumns(suppliersElement.closest("table"));
    suppliers.forEach(supplier=>{
      const {row,cells}=createDetailTableRow(suppliersElement.closest("table"),"detail-supplier");
      cells.get("supplier").textContent=supplier.name||"—";
      cells.get("partNumber").textContent=supplier.partNumber||p.partNumber||"—";
      cells.get("price").textContent=supplier.price
        ? [supplier.price,supplier.currency].filter(Boolean).join(" ")
        : "—";
      const contactCell=cells.get("contact");
      const contacts=String(supplier.contact||"")
        .split(",")
        .map(contact=>contact.trim())
        .filter(Boolean);
      contactCell.replaceChildren();
      if(contacts.length) {
        contacts.forEach((contact,index)=>{
          if(index) contactCell.append(document.createElement("br"));
          if(/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(contact)) {
            const link=document.createElement("a");
            link.href=`mailto:${contact}`;
            link.textContent=contact;
            contactCell.append(link);
          } else {
            contactCell.append(document.createTextNode(contact));
          }
        });
      } else {
        contactCell.textContent="—";
      }
      const websiteCell=cells.get("website");
      const website=String(supplier.website||"").trim();
      if(/^https?:\/\//i.test(website)) {
        const link=document.createElement("a");
        link.href=website;
        link.target="_blank";
        link.rel="noopener noreferrer";
        link.textContent=website;
        websiteCell.replaceChildren(link);
      } else {
        websiteCell.textContent=website||"—";
      }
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
  if(locationRows.length) {
    const locationColumns=keyedTableColumns(locationsElement.closest("table"));
    locationRows.forEach(location=>{
      const {row,cells}=createDetailTableRow(locationsElement.closest("table"),"detail-location");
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

  const wishlistElement=$("detailWishlistRequests");
  const noWishlist=$("detailNoWishlist");
  if(wishlistElement&&noWishlist) {
    wishlistElement.querySelectorAll("tr[data-detail-wishlist]").forEach(row=>row.remove());
    const requests=wishlistItems
      .filter(item=>item.partId===p.id)
      .slice()
      .sort((a,b)=>String(b.at||"").localeCompare(String(a.at||"")));
    noWishlist.classList.toggle("hidden",requests.length>0);
    const wishlistColumns=keyedTableColumns(wishlistElement.closest("table"));
    requests.forEach(item=>{
      const {row,cells}=createDetailTableRow(wishlistElement.closest("table"),"detail-wishlist");
      cells.get("date").textContent=dateTimeText(item.at);
      cells.get("user").textContent=item.user||"—";
      wishlistColumns.forEach(column=>{
        const cell=cells.get(column);
        if(cell) row.append(cell);
      });
      wishlistElement.append(row);
    });
  }

  const ordersElement=$("detailOrders");
  const noOrders=$("detailNoOrders");
  if(ordersElement&&noOrders) {
    ordersElement.querySelectorAll("tr[data-detail-order]").forEach(row=>row.remove());
    const partOrders=orderItems
      .filter(item=>item.partId===p.id)
      .slice()
      .sort((a,b)=>String(b.at||"").localeCompare(String(a.at||"")));
    noOrders.classList.toggle("hidden",partOrders.length>0);
    const orderColumns=keyedTableColumns(ordersElement.closest("table"));
    partOrders.forEach(order=>{
      const {row,cells}=createDetailTableRow(ordersElement.closest("table"),"detail-order");
      const naq=String(order.naq||"").replace(/\D/g,"");
      const nao=String(order.nao||"").replace(/\D/g,"");
      cells.get("naq").textContent=naq?`NAQ${naq}`:"—";
      cells.get("nao").textContent=nao?`NAO${nao}`:"—";
      cells.get("supplier").textContent=order.supplier||"—";
      cells.get("qty").textContent=order.qty?`${order.qty} ${order.unit||partUnit(p)}`:"—";
      cells.get("ordered").textContent=order.at?new Date(order.at).toLocaleDateString("cs-CZ"):"—";
      orderColumns.forEach(column=>{
        const cell=cells.get(column);
        if(cell) row.append(cell);
      });
      ordersElement.append(row);
    });
  }

  openDialog($("detailDialog"));
  observeDetailInfoHeight();

  if(p.image) {
    detailImageLoadPromise=githubImageData(p.image).then(src=>{
      if(currentDetailId===id&&imageElement.isConnected) {
        detailImagePreviewSource=src;
        imageElement.src=src;
      }
      return currentDetailId===id?src:"";
    }).catch(()=>{
      if(currentDetailId===id&&imageElement.isConnected) {
        imageElement.src="assets/images/no-image.svg";
        imageElement.alt="Obrázek není k dispozici";
        imageElement.classList.remove("detail-image--zoomable");
        imageElement.tabIndex=-1;
        imageElement.setAttribute("role","img");
      }
      return "";
    });
  }
}

function showPartImagePreview(part,source) {
  const previewDialog=$("detailImageDialog");
  const previewImage=$("detailImageFull");
  if(!previewImage||!previewDialog) return;
  bindDetailImageZoom();
  resetDetailImageZoom();
  previewImage.src=source;
  previewImage.alt=part.name||"Obrázek dílu";
  previewDialog.querySelector(".dialog-header h2").textContent=part.name||"Obrázek dílu";
  previewDialog.querySelector(".dialog-header .muted").textContent=part.id||"";
  openDialog(previewDialog);
}

async function openStockImage(partId) {
  const part=parts.find(item=>item.id===partId);
  if(!part?.image) return;
  const source=await stockImageData(part.image);
  if(!source||!parts.some(item=>item.id===partId)) {
    toast("Obrázek se nepodařilo načíst.");
    return;
  }
  showPartImagePreview(part,source);
}

async function openDetailImage() {
  const id=currentDetailId;
  const part=parts.find(item=>item.id===id);
  if(!part?.image) return;

  let source=detailImagePreviewSource;
  if(!source&&detailImageLoadPromise) source=await detailImageLoadPromise;
  if(currentDetailId!==id||!$("detailDialog")?.open||!source) return;
  showPartImagePreview(part,source);
}


function addToWishlist() {
  if(!hasActiveAccess()) return;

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
    const wishlistItem={
      id:crypto.randomUUID?.()||`W-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      at:new Date().toISOString(),
      user,
      requestedByRole:currentRole,
      partId:p.id,
      partName:p.name,
      totalQty:total(p),
      locations
    };
    wishlistItems=[...wishlistItems,wishlistItem];

    renderWishlist();
    updateNotificationBadge();
    const shouldNotifyReviewers=currentRole==="read"||currentRole==="supervisor";
    const notification=shouldNotifyReviewers?{
      id:`W-${wishlistItem.id}`,
      kind:"wishlist",
      status:"active",
      wishlistItemId:wishlistItem.id,
      partId:p.id,
      partName:p.name,
      requestedBy:user,
      requestedAt:wishlistItem.at
    }:null;
    void enqueueCommit(async()=>{
      await saveWishlistNow();
      if(notification) await saveWishlistNotification(notification);
    }).catch(error=>toast(`Wishlist se nepodařilo kompletně uložit: ${error.message}`));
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

function addToOrders() {
  if(!hasActiveAccess()) return;

  const part=parts.find(item=>item.id===currentDetailId);
  if(!part) {
    toast("Položka nebyla nalezena.");
    return;
  }

  const now=new Date();
  const user=`${currentUser.firstName} ${currentUser.lastName}`;
  const id=crypto.randomUUID?.()||"O-"+Date.now()+"-"+Math.random().toString(16).slice(2);
  const suppliers=(part.suppliers||[]).map(supplier=>({...supplier}));
  const firstSupplier=suppliers[0]||{};
  const request={
    id,
    type:"order",
    status:"pending",
    requestedAt:now.toISOString(),
    requestedBy:user,
    partId:part.id,
    partName:part.name,
    partNumber:firstSupplier.partNumber||part.partNumber||"",
    supplier:firstSupplier.name||"",
    suppliers,
    partNote:part.note||"",
    internalCard:part.internalCard||"",
    price:firstSupplier.price||"",
    currency:firstSupplier.currency||"",
    expectedAt:"",
    received:false,
    note:""
  };
  const returnToScanner=detailReturnToScanner;
  detailReturnToScanner=false;
  const finish=message=>{
    $("detailDialog").close();
    if(returnToScanner) {
      void openQrScanner(`${message} Namiř kameru na další QR kód.`);
    } else {
      toast(message);
    }
  };

  if(isSupervisor()) {
    const button=$("detailAddToOrders");
    void withButtonLoading(button,"Odesílám…",()=>saveMovementRequest(request))
      .then(()=>finish("Požadavek na objednávku byl odeslán ke schválení."))
      .catch(error=>{
        detailReturnToScanner=returnToScanner;
        toast(`Požadavek na objednávku se nepodařilo odeslat: ${error.message}`);
      });
    return;
  }

  orderItems=[...orderItems,orderItemFromRequest(request)];
  queueOrderSave();
  finish("Přidáno do objednávek.");
}


