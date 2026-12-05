// PŘEPÍNÁNÍ OBRAZOVEK
// =========================================================

function keyedTableColumns(table) {
  return [...table.querySelectorAll("thead th[data-column]")]
    .map(header=>header.dataset.column);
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
const listBatchSize=50;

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
  const nav=document.querySelector(".mobile-bottom-nav");
  const indicator=nav?.querySelector(".mobile-nav-indicator");
  const button=[...(nav?.querySelectorAll(".nav-btn[data-view]")||[])]
    .find(item=>item.dataset.view===view&&item.getClientRects().length>0);
  if(!indicator||!button) return;

  indicator.style.left=`${button.offsetLeft}px`;
  indicator.style.width=`${button.offsetWidth}px`;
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
  closeAllListFilters(view);

  document.querySelectorAll(".nav-btn").forEach(b=>{
    b.classList.toggle("active",b.dataset.view===view);
  });
  moveMobileNavIndicator(view);

  document.querySelectorAll("#appView .view").forEach(screen=>{
    screen.classList.add("hidden");
  });

  document.querySelectorAll("[data-page-heading]").forEach(heading=>{
    heading.classList.toggle("hidden",heading.dataset.pageHeading!==view);
  });

  document.querySelectorAll("#appFilters [data-filter-view]").forEach(filter=>{
    filter.classList.toggle("hidden",filter.dataset.filterView!==view);
  });

  const activeScreen={
    stock: "stockView",
    history: "historyView",
    wishlist: "wishlistView",
    orders: "ordersView"
  }[view];

  $(activeScreen)?.classList.remove("hidden");
  if(view==="history") {
    renderHistory();
  }

  if(view==="wishlist") {
    renderWishlist();
  }

  if(view==="orders") {
    renderOrders();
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

let listSearchRelatedIndex={sources:[],lengths:[],byPart:new Map()};

function matchesListSearch(query,...records) {
  const normalize=value=>String(value??"")
    .toLocaleLowerCase("cs-CZ")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu,"")
    .replace(/[^\p{Letter}\p{Number}]+/gu," ")
    .trim()
    .replace(/\s+/g," ");
  const term=normalize(query);
  if(!term) return true;

  const roots=records.flat(Infinity);
  const partIds=new Set();
  const visitedIds=new WeakSet();
  const collectPartIds=(value,isRoot=false)=>{
    if(!value||typeof value!=="object"||visitedIds.has(value)) return;
    visitedIds.add(value);
    if(value.partId!==null&&value.partId!==undefined) partIds.add(String(value.partId));
    if(isRoot&&value.id!==null&&value.id!==undefined&&(
      "locations" in value||"suppliers" in value||"minimumQty" in value||"name" in value
    )) partIds.add(String(value.id));
    Object.values(value).forEach(child=>collectPartIds(child));
  };
  roots.forEach(record=>collectPartIds(record,true));

  const sources=[wishlistItems,orderItems,historyItems,movementRequests];
  if(sources.some((source,index)=>
    source!==listSearchRelatedIndex.sources[index]||
    source.length!==listSearchRelatedIndex.lengths[index]
  )) {
    const byPart=new Map();
    sources.forEach(source=>source.forEach(record=>{
      if(record?.partId===null||record?.partId===undefined) return;
      const id=String(record.partId);
      if(!byPart.has(id)) byPart.set(id,[]);
      byPart.get(id).push(record);
    }));
    listSearchRelatedIndex={sources:sources.slice(),lengths:sources.map(source=>source.length),byPart};
  }

  const relatedRecords=[...partIds].flatMap(id=>listSearchRelatedIndex.byPart.get(id)||[]);
  const searchableValues=[];
  const visitedValues=new WeakSet();
  const collectValues=(value,key="")=>{
    if(value===null||value===undefined) return;
    if(typeof value==="string") {
      if(!value.startsWith("data:image/")) searchableValues.push(value);
      if(/^(naq|nao)$/i.test(key)&&value.trim()) {
        searchableValues.push(`${key.toUpperCase()}${value}`,`${key.toUpperCase()} ${value}`);
      }
      if(/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) {
        const date=new Date(value.length===10?`${value}T00:00:00`:value);
        if(!Number.isNaN(date.getTime())) {
          searchableValues.push(date.toLocaleDateString("cs-CZ"));
          if(value.includes("T")) searchableValues.push(date.toLocaleString("cs-CZ"));
        }
      }
      return;
    }
    if(typeof value==="number"||typeof value==="boolean") {
      searchableValues.push(value);
      if(/^(naq|nao)$/i.test(key)) {
        searchableValues.push(`${key.toUpperCase()}${value}`,`${key.toUpperCase()} ${value}`);
      }
      return;
    }
    if(typeof value!=="object"||visitedValues.has(value)) return;
    visitedValues.add(value);
    if("rack" in value||"box" in value) searchableValues.push(formatLocation(value));
    const quantity=value.qty??value.totalQty??value.quantity;
    if(quantity!==null&&quantity!==undefined&&value.unit) {
      searchableValues.push(`${quantity} ${value.unit}`);
    }
    if(Array.isArray(value.locations)) {
      const partQuantity=total(value);
      const unit=partUnit(value);
      searchableValues.push(partQuantity,`${partQuantity} ${unit}`);
    }
    if(value instanceof Date) {
      searchableValues.push(value.toISOString());
      return;
    }
    Object.entries(value).forEach(([childKey,child])=>collectValues(child,childKey));
  };
  [...roots,...relatedRecords].forEach(collectValues);
  if(/^\d+$/.test(term)) {
    const canonicalDigits=value=>String(value).replace(/^0+(?=\d)/,"");
    return searchableValues.some(value=>{
      if(typeof value==="number") return canonicalDigits(value)===canonicalDigits(term);
      const text=String(value??"").trim();
      if(/^\d+$/.test(text)) return canonicalDigits(text)===canonicalDigits(term);
      const isDate=/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(text)||/^\d{1,2}\.\s*\d{1,2}\.\s*\d{4}/.test(text);
      if(!isDate&&!/\p{Letter}/u.test(text)) return false;
      return (text.match(/\d+/g)||[]).some(digits=>canonicalDigits(digits)===canonicalDigits(term));
    });
  }
  return searchableValues.some(value=>normalize(value).includes(term));
}

function render() {
  const q=$("searchInput").value;
  const availability=stockAvailabilitySelection;
  const selectedTag=stockTagSelection;

  const filtered=parts.filter(p=>{
    const matchesSearch=matchesListSearch(q,p);

    const qty=total(p);
    const min=Number(p.minimumQty)||0;
    const matchesAvailability=availability==="all"||
      (availability==="in"&&qty>0)||
      (availability==="empty"&&qty===0)||
      (availability==="low"&&min>0&&qty<min);
    const matchesTag=selectedTag==="all"||partTags(p)
      .some(tag=>tag.toLocaleLowerCase("cs-CZ")===selectedTag);

    return matchesSearch&&matchesAvailability&&matchesTag;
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
  const q=$("searchInput").value;
  const now=new Date();

  const knownRequestIds=new Set(historyItems.map(item=>item.requestId).filter(Boolean));
  const pendingRows=canReviewMovementRequests()
    ? movementRequests
      .filter(request=>
        request.status==="pending"&&
        (request.type==="in"||request.type==="out")&&
        !knownRequestIds.has(request.id)
      )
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

  const partsById=new Map(parts.map(part=>[part.id,part]));
  const rows=[...historyItems,...pendingRows]
    .map((h,index)=>({
      ...h,
      _selectionKey:String(h.id||h.requestId||JSON.stringify([h.at,h.type,h.partId,h.location,h.qty,h.user,index]))
    }))
    .filter(h=>{
      const part=partsById.get(h.partId);
      return (historyMovementSelection==="all"||h.type===historyMovementSelection)&&
        historyDateMatches(h.at,historyPeriodSelection,now)&&
        matchesListSearch(q,h,part);
    })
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
      const selected=selectedHistoryKey===h._selectionKey;
      const row=$("historyMobileRowTemplate").content.firstElementChild.cloneNode(true);
      row.classList.toggle("movement-pending",h.status==="pending");
      row.classList.toggle("selected",selected);
      row.dataset.historyKey=h._selectionKey;
      row.dataset.partId=h.partId||"";
      row.querySelector("[data-history-date]").textContent=dateTimeText(h.at);
      row.querySelector("[data-history-name]").textContent=h.partName||"—";
      row.querySelector("[data-history-type]").textContent=movement;
      row.querySelector("[data-history-user]").textContent=h.user||"—";
      const approval=row.querySelector("[data-history-approval]");
      approval.textContent=h.approvedBy?`Schválil: ${h.approvedBy}`:"";
      approval.classList.toggle("hidden",!h.approvedBy);
      row.querySelector("[data-history-movement]")
        .classList.add(`history-row-movement--${h.type==="in"?"in":"out"}`);
      row.querySelector("[data-history-location-label]").textContent=
        formatLocationText(h.location)||"—";
      row.querySelector("[data-history-quantity]").textContent=
        `${sign}${h.qty} ${historyUnit(h)}`;
      return row;
    },'<p class="table-message">Historie je prázdná.</p>');
  } else {
    clearBatchedList(historyList);
    renderListInBatches(historyTable,rows,h=>{
      const sign=h.type==="in"?"+":"−";
      const selected=selectedHistoryKey===h._selectionKey;
      const row=$("historyDesktopRowTemplate").content.firstElementChild.cloneNode(true);
      row.classList.toggle("movement-pending",h.status==="pending");
      row.classList.toggle("selected",selected);
      row.dataset.historyKey=h._selectionKey;
      row.dataset.partId=h.partId||"";
      row.querySelector("[data-history-date]").textContent=dateTimeText(h.at);
      row.querySelector("[data-history-user]").textContent=h.user||"—";
      const approval=row.querySelector("[data-history-approval]");
      approval.textContent=h.approvedBy?`Schválil: ${h.approvedBy}`:"";
      approval.classList.toggle("hidden",!h.approvedBy);
      row.querySelector("[data-history-approval-break]")
        .classList.toggle("hidden",!h.approvedBy);
      row.querySelector("[data-history-name]").textContent=h.partName||"—";
      row.querySelector("[data-history-part-id]").textContent=h.partId||"";
      row.querySelector("[data-history-type]").textContent=
        h.type==="in"?"Naskladnění":"Vyskladnění";
      row.querySelector("[data-history-location]").textContent=
        formatLocationText(h.location);
      row.querySelector("[data-history-quantity]").textContent=
        `${sign}${h.qty} ${historyUnit(h)}`;
      return row;
    },'<tr><td colspan="6">Historie je prázdná.</td></tr>');
  }
}

function historyPeriodBounds(period,now=new Date()) {
  const todayStart=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  const tomorrow=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1);
  const mondayOffset=(todayStart.getDay()+6)%7;
  const weekStart=new Date(todayStart);
  weekStart.setDate(weekStart.getDate()-mondayOffset);
  const nextWeekStart=new Date(weekStart);
  nextWeekStart.setDate(nextWeekStart.getDate()+7);

  switch(period) {
    case "today": return {start:todayStart,end:tomorrow};
    case "yesterday": return {start:new Date(todayStart.getFullYear(),todayStart.getMonth(),todayStart.getDate()-1),end:todayStart};
    case "this-week": return {start:weekStart,end:nextWeekStart};
    case "last-week": {
      const start=new Date(weekStart);
      start.setDate(start.getDate()-7);
      return {start,end:weekStart};
    }
    case "this-month": return {
      start:new Date(now.getFullYear(),now.getMonth(),1),
      end:new Date(now.getFullYear(),now.getMonth()+1,1)
    };
    case "last-month": return {
      start:new Date(now.getFullYear(),now.getMonth()-1,1),
      end:new Date(now.getFullYear(),now.getMonth(),1)
    };
    case "this-year": return {
      start:new Date(now.getFullYear(),0,1),
      end:new Date(now.getFullYear()+1,0,1)
    };
    case "last-year": return {
      start:new Date(now.getFullYear()-1,0,1),
      end:new Date(now.getFullYear(),0,1)
    };
    default: return null;
  }
}

function historyDateMatches(value,period,now=new Date()) {
  if(period==="all") return true;
  const date=new Date(value);
  const bounds=historyPeriodBounds(period,now);
  return !!bounds&&!Number.isNaN(date.getTime())&&date>=bounds.start&&date<bounds.end;
}

function listFilterConfig(view) {
  if(view==="stock") {
    return {
      controls:["stockFilter","stockTagFilter"],
      values:()=>[stockAvailabilitySelection,stockTagSelection],
      save:values=>[stockAvailabilitySelection,stockTagSelection]=values,
      render
    };
  }
  if(view==="history") {
    return {
      controls:["historyPeriodFilter","historyFilter"],
      values:()=>[historyPeriodSelection,historyMovementSelection],
      save:values=>[historyPeriodSelection,historyMovementSelection]=values,
      render:renderHistory
    };
  }
  if(view==="orders") {
    return {
      controls:["ordersPeriodFilter","ordersDeliveryFilter"],
      values:()=>[ordersPeriodSelection,ordersDeliverySelection],
      save:values=>[ordersPeriodSelection,ordersDeliverySelection]=values,
      render:renderOrders
    };
  }
  return null;
}

function updateListFilterCount(view) {
  const config=listFilterConfig(view);
  const badge=$(`${view}FilterCount`);
  if(!config||!badge) return;
  const count=config.values().filter(value=>value!=="all").length;
  badge.textContent=String(count);
  badge.classList.toggle("hidden",count===0);
}

function closeListFilter(view) {
  $(`${view}FilterPopover`)?.classList.add("hidden");
  $(`${view}FilterToggle`)?.setAttribute("aria-expanded","false");
}

function closeAllListFilters(exceptView=null) {
  document.querySelectorAll("[data-filter-toggle]").forEach(toggle=>{
    const control=toggle.closest("[data-filter-view]");
    if(!control) return;
    if(control.dataset.filterView!==exceptView) closeListFilter(control.dataset.filterView);
  });
}

function toggleListFilter(view) {
  const config=listFilterConfig(view);
  const popover=$(`${view}FilterPopover`);
  if(!config||!popover) return;
  if(!popover.classList.contains("hidden")) {
    closeListFilter(view);
    return;
  }
  closeAllListFilters(view);
  config.controls.forEach((id,index)=>{
    const control=$(id);
    if(control) control.value=config.values()[index];
  });
  popover.classList.remove("hidden");
  $(`${view}FilterToggle`)?.setAttribute("aria-expanded","true");
}

function applyListFilter(view) {
  const config=listFilterConfig(view);
  if(!config) return;
  config.save(config.controls.map(id=>$(id)?.value||"all"));
  updateListFilterCount(view);
  closeListFilter(view);
  config.render();
}

function clearListFilter(view) {
  const config=listFilterConfig(view);
  if(!config) return;
  config.save(config.controls.map(()=>"all"));
  config.controls.forEach(id=>{
    const control=$(id);
    if(control) control.value="all";
  });
  updateListFilterCount(view);
  closeListFilter(view);
  config.render();
}


// =========================================================
// WISHLIST
// =========================================================

function renderOrders() {
  const list=$("ordersList");
  const table=$("ordersTable");
  if(!list||!table) return;

  const query=$("searchInput").value;
  const now=new Date();
  const partsById=new Map(parts.map(part=>[String(part.id),part]));
  const items=orderItems
    .slice()
    .sort((a,b)=>String(b.at||"").localeCompare(String(a.at||"")))
    .filter(item=>matchesListSearch(query,item,partsById.get(String(item.partId))))
    .filter(item=>
      historyDateMatches(item.at,ordersPeriodSelection,now)&&
      (ordersDeliverySelection==="all"||
        (ordersDeliverySelection==="delivered"?Boolean(item.received):!item.received))
    );

  const mobileDevice=isMobileDevice();
  if(mobileDevice) {
    clearBatchedList(table);
    renderListInBatches(list,items,item=>{
      const row=$("orderMobileRowTemplate").content.firstElementChild.cloneNode(true);
      row.dataset.orderId=item.id;
      row.querySelector("[data-order-name]").textContent=item.partName||item.partId||"—";
      row.querySelector("[data-order-status]").textContent=item.received?"Dodáno":"Čeká na dodání";
      row.querySelector("[data-order-created]").textContent=`Objednáno ${dateTimeText(item.at)} · ${item.user||"—"}`;
      row.querySelector("[data-order-supplier]").textContent=`${item.supplier||"Bez dodavatele"} · ${item.partNumber||"Bez objednacího čísla"}`;
      row.querySelector("[data-order-internal-card]").textContent=`Interní karta: ${item.internalCard||"—"}`;
      row.querySelector("[data-order-price]").textContent=`Cena: ${[item.price,item.currency].filter(Boolean).join(" ")||"—"}`;
      const partNote=row.querySelector("[data-order-part-note]");
      partNote.textContent=item.partNote?`Poznámka z karty: ${item.partNote}`:"";
      partNote.classList.toggle("hidden",!item.partNote);
      row.querySelector("[data-order-received]").checked=Boolean(item.received);
      row.querySelector("[data-order-expected]").value=item.expectedAt||"";
      row.querySelector("[data-order-note]").value=item.note||"";
      return row;
    },'<p class="table-message">Objednávky jsou prázdné.</p>');
  } else {
    clearBatchedList(list);
    renderListInBatches(table,items,item=>{
      const row=$("orderDesktopRowTemplate").content.firstElementChild.cloneNode(true);
      row.dataset.orderId=item.id;
      row.querySelector("[data-order-created]").textContent=dateTimeText(item.at);
      row.querySelector("[data-order-user]").textContent=item.user||"—";
      row.querySelector("[data-order-name]").textContent=item.partName||item.partId||"—";
      const partNote=row.querySelector("[data-order-part-note]");
      partNote.textContent=item.partNote||"";
      partNote.classList.toggle("hidden",!item.partNote);
      row.querySelector("[data-order-supplier]").textContent=item.supplier||"—";
      row.querySelector("[data-order-number]").textContent=item.partNumber||"—";
      row.querySelector("[data-order-internal-card]").textContent=item.internalCard||"—";
      row.querySelector("[data-order-price]").textContent=[item.price,item.currency].filter(Boolean).join(" ")||"—";
      row.querySelector("[data-order-expected]").value=item.expectedAt||"";
      row.querySelector("[data-order-received]").checked=Boolean(item.received);
      row.querySelector("[data-order-note]").value=item.note||"";
      return row;
    },'<tr><td colspan="9">Objednávky jsou prázdné.</td></tr>');
  }
}

function saveOrderField(event) {
  const input=event.target.closest("[data-order-received], [data-order-expected], [data-order-note]");
  const row=input?.closest("[data-order-id]");
  if(!input||!row) return;
  const item=orderItems.find(order=>String(order.id)===row.dataset.orderId);
  if(!item) return;

  if(input.hasAttribute("data-order-received")) item.received=input.checked;
  else if(input.hasAttribute("data-order-expected")) item.expectedAt=input.value;
  else item.note=input.value;
  const status=row.querySelector("[data-order-status]");
  if(status) status.textContent=item.received?"Dodáno":"Čeká na dodání";
  queueOrderSave();
  if(input.hasAttribute("data-order-received")&&ordersDeliverySelection!=="all") {
    renderOrders();
  }
}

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

  const partsById=new Map(parts.map(part=>[part.id,part]));
  const q=$("searchInput").value;
  const f=$("wishlistFilter").value;
  const groups=[...grouped.values()].filter(group=>{
    const part=partsById.get(group.partId);
    const locations=part?.locations||group.locations||[];
    return f==="all"&&matchesListSearch(q,group,part,locations);
  });
  const locationsFor=group=>{
    const part=partsById.get(group.partId);
    const locations=part
      ? (part.locations||[])
      : (Array.isArray(group.locations)?group.locations:[]);
    if(locations.length) {
      return locations.map(location=>({
        label:formatLocation(location)||"—",
        quantity:`${Number(location.qty)||0} ${location.unit||partUnit(part)}`
      }));
    }
    return [{
      label:part?"—":formatLocationText(group.location)||"—",
      quantity:group.totalQty==null
        ? "—"
        : `${Number(group.totalQty)||0} ${group.unit||partUnit(part)}`
    }];
  };

  if(isMobileDevice()) {
    clearBatchedList(table);
    renderListInBatches(list,groups,group=>{
      const part=partsById.get(group.partId);
      const quantity=part?total(part):group.totalQty;
      const row=$("wishlistMobileRowTemplate").content.firstElementChild.cloneNode(true);
      row.dataset.id=group.partId||"";
      row.classList.toggle("selected",selectedPartId===group.partId);
      row.setAttribute("aria-label",`Otevřít detail ${part?.name||group.partName||""}`);
      row.querySelector("[data-wishlist-name]").textContent=part?.name||group.partName||"—";

      const requestRows=group.requests.map(request=>{
        const requestRow=document.createElement("div");
        requestRow.className="wishlist-request";
        const date=document.createElement("span");
        date.textContent=dateTimeText(request.at);
        const user=document.createElement("span");
        user.textContent=request.user||"—";
        requestRow.append(date,user);
        return requestRow;
      });
      row.querySelector("[data-wishlist-requests]").replaceChildren(...requestRows);
      row.querySelector("[data-wishlist-total]").textContent=quantity==null
        ? "—"
        : `${Number(quantity)||0} ${partUnit(part)}`;

      const locationRows=locationsFor(group).map(location=>{
        const locationRow=document.createElement("div");
        locationRow.className="wishlist-location";
        const label=document.createElement("span");
        label.textContent=location.label;
        const amount=document.createElement("strong");
        amount.textContent=location.quantity;
        locationRow.append(label,amount);
        return locationRow;
      });
      row.querySelector("[data-wishlist-locations]").replaceChildren(...locationRows);
      return row;
    },'<p class="table-message">Wishlist je prázdný.</p>');
  } else {
    clearBatchedList(list);
    const columns=keyedTableColumns(table.closest("table"));
    renderListInBatches(table,groups,group=>{
      const part=partsById.get(group.partId);
      const totalQty=part?total(part):group.totalQty;
      const row=$("wishlistDesktopRowTemplate").content.firstElementChild.cloneNode(true);
      const cellsByColumn=new Map(
        [...row.children].map(cell=>[cell.dataset.column,cell])
      );
      row.replaceChildren(...columns.map(column=>cellsByColumn.get(column)).filter(Boolean));
      row.dataset.id=group.partId||"";
      row.classList.toggle("selected",selectedPartId===group.partId);

      setTableLines(
        row.querySelector("[data-wishlist-date]"),
        group.requests.map(request=>dateTimeText(request.at))
      );
      row.querySelector("[data-wishlist-name]").textContent=part?.name||group.partName||"—";
      setTableLines(
        row.querySelector("[data-wishlist-locations]"),
        locationsFor(group).map(location=>`${location.label} (${location.quantity})`)
      );
      const quantity=document.createElement("span");
      quantity.className="qty";
      quantity.textContent=totalQty==null?"—":`${Number(totalQty)||0} ${partUnit(part)}`;
      row.querySelector("[data-wishlist-total]").replaceChildren(quantity);
      setTableLines(
        row.querySelector("[data-wishlist-users]"),
        group.requests.map(request=>request.user||"—")
      );
      return row;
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
  pending.filter(request=>request.type==="in"||request.type==="out").forEach(request=>{
    const part=partsById.get(request.partId);
    let remaining=remainingByPart.has(request.partId)
      ? remainingByPart.get(request.partId)
      : part?total(part):0;
    remaining+=request.type==="in"?(Number(request.qty)||0):-(Number(request.qty)||0);
    remainingByPart.set(request.partId,remaining);
    remainderByRequest.set(request.id,Math.max(0,remaining));
  });

  renderListInBatches(list,pending,request=>{
    if(request.type==="order") {
      return `
        <article class="user-row movement-request-row movement-request-row--order">
          <span class="user-row-info">
            <strong>Objednávka: ${esc(request.partName||"—")}</strong>
            <small>Požadavek od ${esc(request.requestedBy||"—")} · ${dateTimeText(request.requestedAt)}</small>
            <small>${esc(request.supplier||"Bez dodavatele")} · ${esc(request.partNumber||request.partId||"")}</small>
          </span>
        </article>`;
    }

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
  },'<p class="muted">Žádné požadavky nečekají na schválení.</p>');

  const status=$("notificationsStatus");
  if(status) status.textContent="";
  updateNotificationBadge();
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


