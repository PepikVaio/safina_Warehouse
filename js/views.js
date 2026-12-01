// PŘEPÍNÁNÍ OBRAZOVEK
// =========================================================

function keyedTableColumns(table) {
  return [...table.querySelectorAll("thead th[data-column]")]
    .map(header=>header.dataset.column);
}

function keyedTablePermissions(table) {
  return Object.fromEntries(
    [...table.querySelectorAll("thead th[data-column][data-permission]")]
      .map(header=>[header.dataset.column,header.dataset.permission])
  );
}

function permissionAttribute(permission) {
  return permission?` data-permission="${esc(permission)}"`:"";
}

function keyedTableCells(columns,cells,permissions={}) {
  return columns
    .map(column=>`<td data-column="${esc(column)}"${permissionAttribute(permissions[column])}>${cells[column]??""}</td>`)
    .join("");
}

function stockRowImage(wrapper,part) {
  const placeholder=wrapper.querySelector(".stock-image-placeholder");
  if(!part.image) return null;

  const image=document.createElement("img");
  image.dataset.stockImage=part.image;
  image.alt="";
  image.loading="lazy";
  placeholder?.replaceWith(image);
  return image;
}

function setTableLines(element,values) {
  element.replaceChildren();
  values.filter(value=>value!=="").forEach((value,index)=>{
    if(index) element.append(document.createElement("br"));
    element.append(document.createTextNode(value));
  });
}

const batchedListStates=new WeakMap();
const listBatchSize=60;

function clearBatchedList(container) {
  if(!container) return;
  batchedListStates.get(container)?.observer?.disconnect();
  const state={observer:null};
  batchedListStates.set(container,state);
  container.replaceChildren();
  return state;
}

function renderListInBatches(container,items,renderItem,emptyMarkup,batchSize=listBatchSize,afterBatch=null) {
  if(!container) return;
  const state=clearBatchedList(container);

  if(!items.length) {
    if(typeof emptyMarkup==="string") container.insertAdjacentHTML("beforeend",emptyMarkup);
    else if(emptyMarkup) container.append(emptyMarkup);
    return;
  }

  let cursor=0;

  const appendBatch=()=>{
    if(batchedListStates.get(container)!==state) return;
    container.querySelector(":scope > .list-load-sentinel")?.remove();

    const previousLast=container.lastElementChild;
    const fragment=document.createDocumentFragment();
    let markup="";
    const end=Math.min(cursor+batchSize,items.length);
    for(;cursor<end;cursor++) {
      const result=renderItem(items[cursor],cursor);
      if(typeof result==="string") markup+=result;
      else if(result instanceof Node) fragment.append(result);
    }

    if(markup) container.insertAdjacentHTML("beforeend",markup);
    if(fragment.childNodes.length) container.append(fragment);
    if(afterBatch) {
      const added=[];
      let node=previousLast?.nextElementSibling||container.firstElementChild;
      while(node) {
        added.push(node);
        node=node.nextElementSibling;
      }
      afterBatch(added);
    }

    if(cursor>=items.length) return;

    let sentinel;
    if(container.tagName==="TBODY") {
      sentinel=document.createElement("tr");
      sentinel.className="list-load-sentinel";
      sentinel.setAttribute("aria-hidden","true");
      const cell=document.createElement("td");
      cell.colSpan=100;
      sentinel.append(cell);
    } else {
      sentinel=document.createElement("div");
      sentinel.className="list-load-sentinel";
      sentinel.setAttribute("aria-hidden","true");
    }
    container.append(sentinel);

    if("IntersectionObserver" in window) {
      if(!state.observer) {
        state.observer=new IntersectionObserver(entries=>{
          const entry=entries.find(item=>item.isIntersecting);
          if(!entry||batchedListStates.get(container)!==state) return;
          state.observer.unobserve(entry.target);
          requestAnimationFrame(appendBatch);
        },{rootMargin:"500px 0px"});
      }
      state.observer.observe(sentinel);
    } else {
      requestAnimationFrame(appendBatch);
    }
  };

  appendBatch();
}

function moveMobileNavIndicator(view) {
  const indicator=document.querySelector(".mobile-bottom-nav .mobile-nav-indicator");
  const index={stock:0,wishlist:1,orders:2,history:3}[view];
  if(!indicator||index===undefined) return;

  // Five fixed equal columns with a 1px gap: position without forcing layout.
  indicator.style.left=`calc(${index*20}% + ${index*0.2}px)`;
}

function switchView(view) {
  if(!hasActiveAccess()) {
    openSettings();
    return;
  }

  if(view==="notifications") {
    void openNotifications();
    return;
  }

  if(view==="orders"&&!$("ordersView")) return;

  document.querySelectorAll(".nav-btn").forEach(b=>{
    b.classList.toggle("active",b.dataset.view===view);
  });
  moveMobileNavIndicator(view);

  document.querySelectorAll("#appView .view").forEach(screen=>{
    screen.classList.add("hidden");
  });

  const activeScreen={
    stock: "stockView",
    history: "historyView",
    wishlist: "wishlistView"
  }[view];

  $(activeScreen)?.classList.remove("hidden");

  const pageCopy={
    stock:{
      eyebrow:"SKLADOVÁ EVIDENCE",
      title:"Přehled skladu",
      description:"Sdílený sklad synchronizovaný přes soukromý GitHub."
    },
    history:{
      eyebrow:"SKLADOVÁ EVIDENCE",
      title:"Historie pohybů",
      description:"Přehled zaznamenaných příjmů a výdejů ve skladu."
    },
    wishlist:{
      eyebrow:"ŽÁDOSTI O DOPLNĚNÍ",
      title:"Wishlist",
      description:"Seznam dílů požadovaných k doplnění skladu."
    }
  }[view];

  $("pageEyebrow").textContent=pageCopy.eyebrow;
  $("pageTitle").textContent=pageCopy.title;
  $("pageDescription").textContent=pageCopy.description;

  if(view==="history") {
    renderHistory();
  }

  if(view==="wishlist") {
    renderWishlist();
  }
}


// =========================================================
// SKLAD
// =========================================================

const stockImageCache=new Map();
let stockImageObserver=null;
let stockListObserver=null;
let stockListRenderVersion=0;

function stockImageData(path) {
  let request=stockImageCache.get(path);
  if(!request) {
    request=githubImageData(path).catch(()=>null);
    stockImageCache.set(path,request);
  }
  return request;
}

function loadVisibleStockImages(targetImages=null) {
  if(!stockImageObserver) {
    stockImageObserver=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(!entry.isIntersecting) return;

        const image=entry.target;
        stockImageObserver.unobserve(image);

        stockImageData(image.dataset.stockImage).then(src=>{
          const imageWrap=image.closest(".stock-row-image, .stock-table-image");
          if(src) {
            image.src=src;
            imageWrap?.classList.add("has-image");
          } else {
            image.src="assets/images/no-image.svg";
            image.removeAttribute("data-stock-image");
            imageWrap?.classList.add("image-missing");
          }
        });
      });
    },{rootMargin:"180px"});
  }

  const images=targetImages||document.querySelectorAll("#partsList img[data-stock-image], #partsTable img[data-stock-image]");
  images.forEach(image=>stockImageObserver.observe(image));
}

function render() {
  const q=$("searchInput").value.toLocaleLowerCase("cs-CZ");
  const f=$("stockFilter").value;

  const filtered=parts.filter(p=>{
    const t=[
      p.name,
      p.partNumber,
      p.id,
      p.internalCard,
      p.costCenter,
      p.machine,
      p.note,
      ...(p.suppliers||[]).flatMap(s=>[s.name,s.price])
    ].join(" ").toLocaleLowerCase("cs-CZ");

    const qty=total(p);
    const min=Number(p.minimumQty)||0;

    return t.includes(q)&&(
      f==="all"||
      (f==="in"&&qty>0)||
      (f==="empty"&&qty===0)||
      (f==="low"&&min>0&&qty<min)
    );
  });

  const mobileList=$("partsList");
  const tableBody=$("partsTable");
  const columns=keyedTableColumns(tableBody.closest("table"));
  const mobileDevice=isMobileDevice();
  const renderVersion=++stockListRenderVersion;
  stockListObserver?.disconnect();
  stockListObserver=null;
  mobileList.replaceChildren();
  clearBatchedList(tableBody);

  if(!stockLoadMessage) {
    if(filtered.length) {
      if(mobileDevice) {
        let cursor=0;
        const appendNextBatch=()=>{
          if(renderVersion!==stockListRenderVersion) return;
          mobileList.querySelector(".stock-list-sentinel")?.remove();
          const fragment=document.createDocumentFragment();
          const batchImages=[];
        const end=Math.min(cursor+listBatchSize,filtered.length);

          for(;cursor<end;cursor++) {
            const part=filtered[cursor];
            const qty=total(part);
            const minimum=Number(part.minimumQty)||0;
            const locationText=(part.locations||[])
              .map(location=>formatLocation(location))
              .filter(Boolean)
              .join(" | ");
            const row=$("stockMobileRowTemplate").content.firstElementChild.cloneNode(true);
            row.dataset.id=part.id;
            row.classList.toggle("selected",selectedPartId===part.id);
            row.classList.toggle("below-minimum",minimum>0&&qty<minimum);
            row.setAttribute("aria-label",part.name||part.id||"Položka skladu");
            const image=stockRowImage(row.querySelector(".stock-row-image"),part);
            if(image) batchImages.push(image);
            row.querySelector(".stock-row-name").textContent=part.name||"";
            row.querySelector(".stock-row-id").textContent=part.id||"—";
            const location=row.querySelector(".stock-row-location");
            location.textContent=locationText;
            location.classList.toggle("hidden",!locationText);
            const quantity=row.querySelector(".stock-row-qty");
            quantity.textContent=`${qty} ${partUnit(part)}`;
            quantity.classList.toggle("zero",qty===0);
            fragment.append(row);
          }

          mobileList.append(fragment);
          loadVisibleStockImages(batchImages);

          if(cursor<filtered.length) {
            const sentinel=document.createElement("span");
            sentinel.className="stock-list-sentinel";
            sentinel.setAttribute("aria-hidden","true");
            mobileList.append(sentinel);

            if("IntersectionObserver" in window) {
              stockListObserver=new IntersectionObserver(entries=>{
                const entry=entries.find(item=>item.isIntersecting);
                if(!entry) return;
                stockListObserver.unobserve(entry.target);
                requestAnimationFrame(appendNextBatch);
              },{rootMargin:"500px 0px"});
              stockListObserver.observe(sentinel);
            } else {
              requestAnimationFrame(appendNextBatch);
            }
          }
        };

        appendNextBatch();
      } else renderListInBatches(tableBody,filtered,part=>{
        const qty=total(part);
        const minimum=Number(part.minimumQty)||0;
        const locationEntries=(part.locations||[])
          .map(location=>({text:formatLocation(location),qty:Number(location.qty)||0,unit:location.unit||partUnit(part)}))
          .filter(location=>location.text);
        const locationText=locationEntries.map(location=>location.text).join(" | ");
        const supplier=part.suppliers?.[0]||{};

        const desktopRow=$("stockDesktopRowTemplate").content.firstElementChild.cloneNode(true);
          desktopRow.dataset.id=part.id;
          desktopRow.classList.toggle("selected",selectedPartId===part.id);
          desktopRow.classList.toggle("below-minimum",minimum>0&&qty<minimum);
          stockRowImage(desktopRow.querySelector(".stock-table-image"),part);
          desktopRow.querySelector(".stock-cell-name").textContent=part.name||"";
          desktopRow.querySelector(".stock-cell-id").textContent=part.id||"—";
          desktopRow.querySelector(".stock-cell-part-number").textContent=part.partNumber||"—";
          desktopRow.querySelector(".stock-cell-qty").textContent=`${qty} ${partUnit(part)}`;
          desktopRow.querySelector(".stock-cell-qty").classList.toggle("zero",qty===0);
          desktopRow.querySelector(".stock-cell-minimum").textContent=minimum?`${minimum} ${partUnit(part)}`:"—";
          setTableLines(
            desktopRow.querySelector(".stock-cell-location"),
            locationEntries.length?locationEntries.map(location=>`${location.text} (${location.qty} ${location.unit})`):["—"]
          );
          desktopRow.querySelector(".stock-cell-supplier").textContent=supplier.name||"—";
          desktopRow.querySelector(".stock-cell-price").textContent=supplier.price||"—";
          setTableLines(
            desktopRow.querySelector(".stock-cell-dates"),
            (part.locations||[]).length?(part.locations||[]).map(location=>dateText(location.stockedAt)):["—"]
          );

          const cells=new Map([...desktopRow.children].map(cell=>[cell.dataset.column,cell]));
          columns.forEach(column=>{
            let cell=cells.get(column);
            if(!cell) {
              cell=document.createElement("td");
              cell.dataset.column=column;
            }
            desktopRow.append(cell);
          });
        return desktopRow;
      },'<tr><td colspan="9">Žádné položky neodpovídají filtru.</td></tr>',listBatchSize,nodes=>{
        loadVisibleStockImages(nodes.flatMap(node=>[...node.querySelectorAll("img[data-stock-image]")]));
      });
    } else {
      if(mobileDevice) {
        const mobileEmpty=document.createElement("p");
        mobileEmpty.className="table-message";
        mobileEmpty.textContent="Žádné položky neodpovídají filtru.";
        mobileList.append(mobileEmpty);
      } else {
        const emptyRow=document.createElement("tr");
        const emptyCell=document.createElement("td");
        emptyCell.colSpan=columns.length;
        emptyCell.textContent="Žádné položky neodpovídají filtru.";
        emptyRow.append(emptyCell);
        tableBody.append(emptyRow);
      }
    }
  }

  if(!mobileDevice&&!filtered.length) loadVisibleStockImages();

  $("statParts").textContent=stockLoadMessage?"…":parts.length;

  $("statQty").textContent=stockLoadMessage?"…":parts.reduce(
    (n,p)=>n+total(p),
    0
  );

  $("statLow").textContent=stockLoadMessage?"…":parts.filter(
    p=>(Number(p.minimumQty)||0)>0&&total(p)<Number(p.minimumQty)
  ).length;
}


// =========================================================
// HISTORIE
// =========================================================

function renderHistory() {
  const q=$("historySearch").value.toLocaleLowerCase("cs-CZ");
  const f=$("historyFilter").value;

  const knownRequestIds=new Set(historyItems.map(item=>item.requestId).filter(Boolean));
  const pendingRows=canReviewMovementRequests()
    ? movementRequests
      .filter(request=>request.status==="pending"&&!knownRequestIds.has(request.id))
      .map(request=>({
        requestId:request.id,
        status:"pending",
        at:request.requestedAt,
        user:request.requestedBy,
        type:request.type,
        partId:request.partId,
        partName:request.partName,
        location:formatLocation(request.location),
        qty:request.qty,
        unit:request.unit||partUnit(parts.find(part=>part.id===request.partId))
      }))
    : [];

  const rows=[...historyItems,...pendingRows]
    .map((h,index)=>({
      ...h,
      _selectionKey:String(h.id||h.requestId||JSON.stringify([h.at,h.type,h.partId,h.location,h.qty,h.user,index]))
    }))
    .filter(h=>
      (f==="all"||h.type===f)&&
      [h.user,h.partName,h.partId,h.location,h.type]
        .join(" ")
        .toLocaleLowerCase("cs-CZ")
        .includes(q)
    )
    .slice()
    .reverse();

  const historyTable=$("historyTable");
  const historyList=$("historyList");
  const historyUnit=h=>h.unit||partUnit(parts.find(part=>part.id===h.partId));

  if(isMobileDevice()) {
    clearBatchedList(historyTable);
    renderListInBatches(historyList,rows,h=>{
      const movement=h.type==="in"?"Naskladnění":"Vyskladnění";
      const sign=h.type==="in"?"+":"−";
      const user=esc(h.user||"—");
      const approval=h.approvedBy?`<small>Schválil: ${esc(h.approvedBy)}</small>`:"";
      const location=formatLocationText(h.location)||"—";
      const selected=selectedHistoryKey===h._selectionKey;
      return `<article class="user-row history-row selectable-row ${h.status==="pending"?"movement-pending":""} ${selected?"selected":""}" data-history-key="${esc(h._selectionKey)}" data-part-id="${esc(h.partId||"")}" tabindex="0">
        <div class="history-row-main">
          <div class="history-row-identity">
            <time class="history-row-date">${esc(dateTimeText(h.at))}</time>
            <strong class="history-row-name">${esc(h.partName||"—")}</strong>
          </div>
          <span class="history-row-movement history-row-movement--${h.type==="in"?"in":"out"}"><span class="history-row-movement-label">${movement}</span><small>${user}</small>${approval}</span>
          <span class="history-row-location">${esc(location)} <strong>${sign}${esc(h.qty)} ${esc(historyUnit(h))}</strong></span>
        </div>
      </article>`;
    },'<p class="table-message">Historie je prázdná.</p>');
  } else {
    clearBatchedList(historyList);
    const columns=keyedTableColumns(historyTable.closest("table"));
    renderListInBatches(historyTable,rows,h=>{
      const sign=h.type==="in"?"+":"−";
      const cells={
        date:dateTimeText(h.at),
        user:`${esc(h.user||"—")}${h.approvedBy?`<br><small>Schválil: ${esc(h.approvedBy)}</small>`:""}`,
        part:`${esc(h.partName)}<br><small>${esc(h.partId)}</small>`,
        movement:h.type==="in"?"Naskladnění":"Vyskladnění",
        location:esc(formatLocationText(h.location)),
        qty:`<span class="qty">${sign}${h.qty} ${esc(historyUnit(h))}</span>`
      };
      const selected=selectedHistoryKey===h._selectionKey;
      return `<tr class="selectable-row ${h.status==="pending"?"movement-pending":""} ${selected?"selected":""}" data-history-key="${esc(h._selectionKey)}" data-part-id="${esc(h.partId||"")}" tabindex="0">${keyedTableCells(columns,cells)}</tr>`;
    },'<tr><td colspan="6">Historie je prázdná.</td></tr>');
  }
}


// =========================================================
// WISHLIST
// =========================================================

function renderWishlist() {
  const table=$("wishlistTable");
  if(!table) return;
  const list=$("wishlistList");

  const grouped=new Map();
  wishlistItems.slice().reverse().forEach(item=>{
    let group=grouped.get(item.partId);
    if(!group) {
      group={...item,requests:[],requestKeys:new Set()};
      grouped.set(item.partId,group);
    }

    const key=wishlistEventKey(item);
    if(!group.requestKeys.has(key)) {
      group.requestKeys.add(key);
      group.requests.push(item);
    }
  });

  const groups=[...grouped.values()];
  const partsById=new Map(parts.map(part=>[part.id,part]));
  const columnPermissions=keyedTablePermissions(table.closest("table"));
  if(isMobileDevice()) {
    clearBatchedList(table);
    renderListInBatches(list,groups,group=>{
      const part=partsById.get(group.partId);
      const itemLocations=part
        ? (part.locations||[])
        : (Array.isArray(group.locations)?group.locations:[]);
      const requests=group.requests.map(request=>
        `<div class="wishlist-request"><span>${esc(dateText(wishlistDateKey(request.at))||"—")}</span><span>${esc(request.user||"—")}</span></div>`
      ).join("");
      const quantity=part?total(part):group.totalQty;
      const locationRows=itemLocations.length
        ? itemLocations.map(location=>{
            const label=formatLocation(location)||"—";
            return `<div class="wishlist-location"${permissionAttribute(columnPermissions.location)}><span>${esc(label)}</span><strong>${Number(location.qty)||0} ${esc(location.unit||partUnit(part))}</strong></div>`;
          }).join("")
        : `<div class="wishlist-location"${permissionAttribute(columnPermissions.location)}><span>${esc(formatLocationText(group.location)||"—")}</span><strong>${group.totalQty==null?"—":`${Number(group.totalQty)||0} ${esc(group.unit||partUnit(part))}`}</strong></div>`;

      return `<article class="user-row wishlist-row selectable-row ${selectedPartId===group.partId?"selected":""}" data-id="${esc(group.partId)}" tabindex="0" aria-label="Otevřít detail ${esc(part?.name||group.partName||"")}">
        <div class="user-row-info">
          <strong>${esc(part?.name||group.partName||"—")}</strong>
          <div class="wishlist-requests">${requests}</div>
        </div>
        <strong class="wishlist-total"${permissionAttribute(columnPermissions.totalQty)}>${quantity==null?"—":`${Number(quantity)||0} ${esc(partUnit(part))}`}</strong>
        <div class="wishlist-locations"${permissionAttribute(columnPermissions.location)}>${locationRows}</div>
      </article>`;
    },'<p class="table-message">Wishlist je prázdný.</p>');
  } else {
    clearBatchedList(list);
    const columns=keyedTableColumns(table.closest("table"));
    renderListInBatches(table,groups,group=>{
      const part=partsById.get(group.partId);
      const itemLocations=part
        ? (part.locations||[])
        : (Array.isArray(group.locations)?group.locations:[]);
      const locations=itemLocations.length
        ? itemLocations.map(location=>
            `${esc(formatLocation(location))} (${Number(location.qty)||0} ${esc(location.unit||partUnit(part))})`
          ).join("<br>")
        : esc(part?"—":formatLocationText(group.location)||"—");
      const totalQty=part?total(part):group.totalQty;

      const cells={
        date:group.requests.map(request=>dateTimeText(request.at)).join("<br>"),
        user:group.requests.map(request=>esc(request.user||"—")).join("<br>"),
        name:esc(part?.name||group.partName||"—"),
        totalQty:`<span class="qty">${totalQty==null?"—":`${Number(totalQty)||0} ${esc(partUnit(part))}`}</span>`,
        location:locations||"—"
      };

      return `<tr data-id="${esc(group.partId)}" tabindex="0" class="selectable-row ${selectedPartId===group.partId?"selected":""}">${keyedTableCells(columns,cells,columnPermissions)}</tr>`;
    },'<tr><td colspan="5">Wishlist je prázdný.</td></tr>');
  }

  loadVisibleStockImages();
}

function renderNotifications() {
  const list=$("notificationsList");
  if(!list) return;
  const pending=movementRequests
    .filter(request=>request.status==="pending")
    .slice()
    .sort((a,b)=>String(a.requestedAt||"").localeCompare(String(b.requestedAt||"")));
  if(notificationBatchActive) pending.forEach(request=>notificationBatchIds.add(request.id));

  const partsById=new Map(parts.map(part=>[part.id,part]));
  const remainingByPart=new Map();
  const remainderByRequest=new Map();
  pending.forEach(request=>{
    const part=partsById.get(request.partId);
    let remaining=remainingByPart.has(request.partId)
      ? remainingByPart.get(request.partId)
      : part?total(part):0;
    remaining+=request.type==="in"?(Number(request.qty)||0):-(Number(request.qty)||0);
    remainingByPart.set(request.partId,remaining);
    remainderByRequest.set(request.id,Math.max(0,remaining));
  });

  renderListInBatches(list,pending,request=>{
    const qty=Number(request.qty)||0;
    const delta=request.type==="in"?`+${qty}`:`−${qty}`;
    const remainder=remainderByRequest.get(request.id)||0;
    const operation=request.type==="in"?"Naskladnění":"Vyskladnění";
    return `
      <article class="user-row movement-request-row" data-request-detail="${esc(request.partId)}" data-request-id="${esc(request.id)}" tabindex="0" role="button" aria-label="Otevřít detail dílu ${esc(request.partName||"")}">
        <span class="user-row-info">
          <strong>${esc(request.partName||"—")}</strong>
          <small><span class="movement-request-light ${request.type==="in"?"movement-request-light--in":"movement-request-light--out"}" aria-hidden="true"></span>${operation} | ${esc(request.requestedBy||"—")} · ${dateTimeText(request.requestedAt)}</small>
          <small>${esc(formatLocation(request.location)||"—")} · ${delta} ${esc(request.unit||partUnit(parts.find(part=>part.id===request.partId)))} (celkem zůstane ${Math.max(0,remainder)} ${esc(request.unit||partUnit(parts.find(part=>part.id===request.partId)))})</small>
        </span>
      </article>`;
  },'<p class="muted">Žádné pohyby nečekají na schválení.</p>');

  const status=$("notificationsStatus");
  if(status) status.textContent="";
  updateNotificationsSaveButtonState();
  updateNotificationBadge();
}

function updateNotificationsSaveButtonState() {
  const hasPendingRequests=movementRequests.some(request=>request.status==="pending");
  const hasPushChange=pushNotificationsDraft!==null&&pushNotificationsDraft!==pushNotificationsEnabled;
  setSaveButtonState($("saveNotifications"),hasPendingRequests||hasPushChange);
}

function updateNotificationBadge() {
  const button=$("notificationsBtn");
  const count=$("notificationsCount");
  const icon=$("notificationsIcon");
  if(!button||!count||!icon) return;
  const pending=movementRequests.filter(request=>request.status==="pending").length;
  count.textContent=pending>99?"99+":String(pending);
  count.classList.toggle("hidden",pending===0);
  icon.src=pending>0||pushNotificationsEnabled?"assets/icons/bell-ring.svg":"assets/icons/bell.svg";
  button.classList.toggle("push-enabled",pushNotificationsEnabled);
  button.setAttribute("aria-label",pending?`Notifikace, čeká ${pending} požadavků`:"Notifikace");
}


