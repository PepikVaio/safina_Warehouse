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
  const availability=appliedFilterValue("stockFilter");
  const selectedTag=appliedFilterValue("stockTagFilter");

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
            const row=$("list-stock").content.firstElementChild.cloneNode(true);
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

        const desktopRow=$("list-stock-desktop").content.firstElementChild.cloneNode(true);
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

  const partsById=new Map(parts.map(part=>[part.id,part]));
  const rows=[...historyItems]
    .map((h,index)=>({
      ...h,
      _selectionKey:String(h.id||h.requestId||JSON.stringify([h.at,h.type,h.partId,h.location,h.qty,h.user,index]))
    }))
    .filter(h=>{
      const part=partsById.get(h.partId);
      const movement=appliedFilterValue("historyFilter");
      const period=appliedFilterValue("historyPeriodFilter");
      return (movement==="all"||h.type===movement)&&
        historyDateMatches(h.at,period,now)&&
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
      const row=$("list-history").content.firstElementChild.cloneNode(true);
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
      const row=$("list-history-desktop").content.firstElementChild.cloneNode(true);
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
      render
    };
  }
  if(view==="history") {
    return {
      controls:["historyPeriodFilter","historyFilter"],
      render:renderHistory
    };
  }
  if(view==="orders") {
    return {
      controls:["ordersPeriodFilter","ordersDeliveryFilter"],
      render:renderOrders
    };
  }
  return null;
}

function appliedFilterValue(id) {
  return $(id)?.dataset.filterAppliedValue??$(id)?.value??"";
}

function htmlSelectedFilterValue(select) {
  if(!select) return "";
  return [...select.options].find(option=>option.defaultSelected)?.value??select.options[0]?.value??"";
}

function updateListFilterCount(view) {
  const config=listFilterConfig(view);
  const badge=$(`${view}FilterCount`);
  if(!config||!badge) return;
  const count=config.controls.filter(id=>{
    const select=$(id);
    return select&&appliedFilterValue(id)!==htmlSelectedFilterValue(select);
  }).length;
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
  config.controls.forEach(id=>{
    const control=$(id);
    if(control) control.value=appliedFilterValue(id);
  });
  popover.classList.remove("hidden");
  $(`${view}FilterToggle`)?.setAttribute("aria-expanded","true");
}

function applyListFilter(view) {
  const config=listFilterConfig(view);
  if(!config) return;
  config.controls.forEach(id=>{
    const control=$(id);
    if(control) control.dataset.filterAppliedValue=control.value;
  });
  updateListFilterCount(view);
  closeListFilter(view);
  config.render();
}

function clearListFilter(view) {
  const config=listFilterConfig(view);
  if(!config) return;
  config.controls.forEach(id=>{
    const control=$(id);
    if(control) {
      const defaultValue=htmlSelectedFilterValue(control);
      control.value=defaultValue;
      control.dataset.filterAppliedValue=defaultValue;
    }
  });
  updateListFilterCount(view);
  closeListFilter(view);
  config.render();
}


// =========================================================
// WISHLIST
// =========================================================

let currentOrderDetailKey=null;

function orderKey(item,index=orderItems.indexOf(item)) {
  return item?.id?`id:${item.id}`:`legacy:${index}`;
}

function orderFromKey(key) {
  if(String(key||"").startsWith("id:")) {
    const id=String(key).slice(3);
    return orderItems.find(item=>String(item.id)===id)||null;
  }
  const index=Number(String(key||"").slice(7));
  return Number.isInteger(index)?orderItems[index]||null:null;
}

function orderReceiptReference(item) {
  return item?.id?`id:${item.id}`:`legacy:${legacyOrderDeleteKey(item)}`;
}

function orderFromReceiptReference(reference) {
  const value=String(reference||"");
  if(value.startsWith("id:")) {
    const id=value.slice(3);
    return orderItems.find(item=>String(item.id)===id)||null;
  }
  if(value.startsWith("legacy:")) {
    const key=value.slice(7);
    return orderItems.find(item=>!item.id&&legacyOrderDeleteKey(item)===key)||null;
  }
  return null;
}

function orderReceiptRemaining(item) {
  const ordered=Number(item?.qty);
  if(!Number.isInteger(ordered)||ordered<1) return 0;
  return Math.max(0,ordered-(Number(item.receivedQty)||0));
}

function recordOrderReceipts(receipts) {
  const totals=new Map();
  receipts.filter(receipt=>receipt.source==="order"&&receipt.orderReceiptRef)
    .forEach(receipt=>{
      const reference=String(receipt.orderReceiptRef);
      const entry=totals.get(reference)||{
        qty:0,unit:receipt.unit||"ks",at:receipt.requestedAt||receipt.at||new Date().toISOString()
      };
      entry.qty+=Number(receipt.qty)||0;
      if(receipt.requestedAt||receipt.at) entry.at=receipt.requestedAt||receipt.at;
      totals.set(reference,entry);
    });
  if(!totals.size) return false;

  totals.forEach((received,reference)=>{
    const order=orderFromReceiptReference(reference);
    if(!order) return;
    const ordered=Number(order.qty)||0;
    const totalReceived=(Number(order.receivedQty)||0)+received.qty;
    order.receivedQty=totalReceived;
    if(totalReceived>=ordered) {
      order.received=true;
      order.deliveredAt=received.at;
      return;
    }

    const date=new Date(received.at);
    const dateLabel=Number.isNaN(date.getTime())?today():date.toLocaleDateString("cs-CZ");
    const receiptNote=`${dateLabel}: naskladněno ${received.qty} ${received.unit}`;
    order.note=[String(order.note||"").trim(),receiptNote].filter(Boolean).join("\n");
  });
  renderOrders();
  return true;
}

function orderDateLabel(value) {
  if(!value) return "—";
  const date=new Date(value);
  return Number.isNaN(date.getTime())?"—":date.toLocaleDateString("cs-CZ");
}

function dateOneMonthAfter(value=new Date()) {
  const date=value instanceof Date
    ?new Date(value.getTime())
    :new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value||""))?`${value}T12:00:00`:value||Date.now());
  if(Number.isNaN(date.getTime())) return dateOneMonthAfter(new Date());
  const year=date.getFullYear();
  const month=date.getMonth()+1;
  const day=date.getDate();
  const target=new Date(year,month,1);
  target.setDate(Math.min(day,new Date(target.getFullYear(),target.getMonth()+1,0).getDate()));
  return `${target.getFullYear()}-${String(target.getMonth()+1).padStart(2,"0")}-${String(target.getDate()).padStart(2,"0")}`;
}

function orderIsOverdue(item,now=new Date()) {
  if(item.received) return false;
  const expected=String(item.expectedAt||"").slice(0,10);
  const match=expected.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!match) return false;
  const due=new Date(Number(match[1]),Number(match[2])-1,Number(match[3]));
  const today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  return due<today;
}

function orderPartiallyReceived(item) {
  const ordered=Number(item.qty);
  const received=Number(item.receivedQty)||0;
  return !item.received&&Number.isFinite(ordered)&&ordered>0&&received>0&&received<ordered;
}

function orderStatusLabel(item) {
  if(item.received) return "Dodáno";
  if(orderPartiallyReceived(item)) return "Částečné dodání…!";
  const hasNaq=Boolean(partOrderCodeDigits(item.naq));
  const hasQuantity=Number.isFinite(Number(item.qty))&&Number(item.qty)>0;
  if(!hasNaq||!hasQuantity) return "Čeká se na poptávku…";
  if(!partOrderCodeDigits(item.nao)) return "Čeká se na objednávku…";
  return "Čeká se na dodání…";
}

function setOrderRowStatus(row,item) {
  const delivered=Boolean(item.received);
  const partial=orderPartiallyReceived(item);
  const statusLine=row.querySelector("[data-order-status-line]");
  statusLine?.classList.toggle("history-row-movement--in",delivered);
  statusLine?.classList.toggle("history-row-movement--out",!delivered&&!partial);
  statusLine?.classList.toggle("order-status-line--partial",partial);
  const status=row.querySelector("[data-order-status]");
  if(status) status.textContent=orderStatusLabel(item);
  const deliveryDate=row.querySelector("[data-order-expected]");
  if(deliveryDate) deliveryDate.textContent=orderDateLabel(delivered?item.deliveredAt:item.expectedAt);
}

function renderOrders() {
  const mobile=isMobileDevice();
  const list=$(mobile?"ordersList":"ordersTable");
  const inactiveList=$(mobile?"ordersTable":"ordersList");
  const template=$(mobile?"list-order":"list-order-desktop");
  if(!list||!template) return;
  clearBatchedList(inactiveList);

  const query=$("searchInput").value;
  const now=new Date();
  const partsById=new Map(parts.map(part=>[String(part.id),part]));
  const ordersPeriod=appliedFilterValue("ordersPeriodFilter");
  const ordersDelivery=appliedFilterValue("ordersDeliveryFilter");
  const deliveryMatches=item=>{
    if(ordersDelivery==="all") return true;
    if(ordersDelivery==="delivered") return Boolean(item.received);
    if(ordersDelivery==="pending") return !item.received;
    if(ordersDelivery==="overdue") return orderIsOverdue(item,now);
    return true;
  };
  const items=orderItems
    .map((item,index)=>({item,index}))
    .sort((a,b)=>String(b.item.at||"").localeCompare(String(a.item.at||"")))
    .filter(({item})=>matchesListSearch(query,item,partsById.get(String(item.partId))))
    .filter(({item})=>historyDateMatches(item.at,ordersPeriod,now)&&deliveryMatches(item));

  renderListInBatches(list,items,({item,index})=>{
    const row=template.content.firstElementChild.cloneNode(true);
    row.dataset.orderKey=orderKey(item,index);
    row.dataset.id=String(item.partId||"");
    const part=partsById.get(String(item.partId));
    const unit=item.unit||part?.unit||partUnit(part);
    row.querySelector("[data-order-naq]").textContent=item.naq?`NAQ${item.naq}`:"NAQ —";
    row.querySelector("[data-order-nao]").textContent=item.nao?`NAO${item.nao}`:"NAO —";
    row.querySelector("[data-order-name]").textContent=item.partName||part?.name||item.partId||"—";
    row.querySelector("[data-order-supplier]").textContent=item.supplier||"—";
    row.querySelector("[data-order-internal-card]").textContent=item.internalCard||part?.internalCard||"—";
    row.querySelector("[data-order-quantity]").textContent=item.qty?`${item.qty} ${unit}`:"—";
    row.querySelector("[data-order-price]").textContent=item.price!==""&&item.price!==null&&item.price!==undefined
      ?`${[item.price,item.currency].filter(Boolean).join(" ")} / ks`
      :"Cena/ks —";
    row.querySelector("[data-order-user]").textContent=item.user||"—";
    row.querySelector("[data-order-created]").textContent=orderDateLabel(item.at);
    const note=String(item.note||"").trim();
    const noteElement=row.querySelector("[data-order-note]");
    if(noteElement) noteElement.textContent=note;
    row.querySelector("[data-order-note-divider]")?.classList.toggle("hidden",!note);
    row.querySelector("[data-order-note-section]")?.classList.toggle("hidden",!note);
    setOrderRowStatus(row,item);
    return row;
  },mobile
    ?'<p class="table-message">Objednávky jsou prázdné.</p>'
    :'<tr><td colspan="11">Objednávky jsou prázdné.</td></tr>');
}

let lastOrderListTap={key:null,at:0};

function handleOrderListClick(event) {
  const row=event.target.closest("[data-order-key]");
  if(row) {
    if(isMobileDevice()) {
      if(canOpenListRow(row)) openOrderDetail(row.dataset.orderKey);
      return;
    }
    selectOrderRow(row);
    const clickedCell=event.target.closest("td");
    const key=`${row.dataset.orderKey}:cell:${clickedCell?.cellIndex??-1}`;
    const now=Date.now();
    if(lastOrderListTap.key===key&&now-lastOrderListTap.at<LIST_DOUBLE_CLICK_MS) {
      lastOrderListTap={key:null,at:0};
      if(canOpenListRow(row)) openOrderDetail(row.dataset.orderKey);
    } else {
      lastOrderListTap={key,at:now};
    }
  }
}

function handleOrderListKeydown(event) {
  if(!["Enter"," ","ArrowLeft","ArrowRight","ArrowDown","ArrowUp"].includes(event.key)) return;
  const row=event.target.closest(".order-row[data-order-key], .order-row-desktop[data-order-key]");
  if(!row||event.target.closest("button")) return;
  if(!isMobileDevice()&&row.matches("tr.order-row-desktop")&&
    ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(event.key)) {
    const nextCell=adjacentDesktopTableCell(row,event.key);
    event.preventDefault();
    if(nextCell) {
      selectOrderRow(nextCell.closest("tr"));
      selectDesktopCopyCell(nextCell);
    }
    return;
  }
  event.preventDefault();
  if(event.key==="ArrowDown"||event.key==="ArrowUp") {
    const container=row.parentElement;
    const rows=[...container.querySelectorAll("[data-order-key]")];
    const next=rows[rows.indexOf(row)+(event.key==="ArrowDown"?1:-1)];
    if(next) selectOrderRow(next);
    return;
  }
  if(canOpenListRow(row)) openOrderDetail(row.dataset.orderKey);
}

function selectOrderRow(row) {
  if(!row) return;
  document.querySelectorAll(".order-row.selected, .order-row-desktop.selected")
    .forEach(selected=>selected.classList.remove("selected"));
  row.classList.add("selected");
  row.focus({preventScroll:true});
}

function renderOrderDetailLineFields(item) {
  const host=$("orderDetailLineFields");
  const template=$(host?.dataset.rowTemplate||"");
  const sourcePart=parts.find(part=>String(part.id)===String(item.partId));
  const row=template?.content?.firstElementChild?.cloneNode(true);
  if(!host||!row) return null;

  host.replaceChildren(row);
  row.querySelector("[data-part-order-id]").value=item.id||"";
  row.querySelector("[data-part-order-naq]").value=partOrderCodeDigits(item.naq);
  row.querySelector("[data-part-order-nao]").value=partOrderCodeDigits(item.nao);
  row.querySelector("[data-part-order-qty]").value=item.qty??"";
  row.querySelector("[data-part-order-date]").value=partOrderDateValue(item.at);
  row.querySelector("[data-part-order-note]").value=item.note||"";

  const supplierSelect=row.querySelector("[data-part-order-supplier]");
  const supplierNames=(sourcePart?.suppliers||[])
    .map(supplier=>String(supplier.name||"").trim())
    .filter(Boolean);
  if(item.supplier&&!supplierNames.includes(item.supplier)) supplierNames.push(item.supplier);
  supplierNames.sort((a,b)=>a.localeCompare(b,"cs-CZ",{sensitivity:"base"}));
  supplierSelect.replaceChildren(...supplierNames.map(name=>new Option(name,name)));
  supplierSelect.value=item.supplier||"";
  if(!supplierSelect.value) supplierSelect.selectedIndex=-1;
  updateSelectPlaceholder(supplierSelect);
  supplierSelect.onchange=()=>updateSelectPlaceholder(supplierSelect);

  row.querySelector(".part-order-remove")?.classList.add("hidden");
  row.querySelectorAll("[data-part-order-naq], [data-part-order-nao]").forEach(input=>{
    input.oninput=()=>{
      const digits=partOrderCodeDigits(input.value);
      if(input.value!==digits) input.value=digits;
    };
  });
  syncDatePlaceholderColor(row.querySelector("[data-part-order-date]"));
  const note=row.querySelector("[data-part-order-note]");
  note.addEventListener("input",()=>fitTextareaToContent(note));
  requestAnimationFrame(()=>fitTextareaToContent(note));
  return row;
}

function openOrderDetail(key) {
  const item=orderFromKey(key);
  if(!item) return;
  currentOrderDetailKey=key;
  $("orderDetailId").value=String(item.id||"");
  $("orderDetailPartId").textContent=item.partId||"";
  $("orderDetailPartName").textContent=item.partName||parts.find(part=>String(part.id)===String(item.partId))?.name||"";
  renderOrderDetailLineFields(item);
  openDialog($("orderDetailDialog"));
}

async function saveOrderDetail(event) {
  event.preventDefault();
  const item=orderFromKey(currentOrderDetailKey);
  if(!item) return;
  const line=$("orderDetailLineFields").firstElementChild;
  if(!line) return;
  const qtyValue=line.querySelector("[data-part-order-qty]").value.trim();
  if(qtyValue&&(!Number.isInteger(Number(qtyValue))||Number(qtyValue)<1)) {
    toast("Počet kusů musí být celé kladné číslo.");
    return;
  }

  const previous=JSON.parse(JSON.stringify(item));
  const date=line.querySelector("[data-part-order-date]").value;
  const supplierName=line.querySelector("[data-part-order-supplier]").value.trim();
  const nextNaq=partOrderCodeDigits(line.querySelector("[data-part-order-naq]").value);
  const startsDeliveryTerm=Boolean(nextNaq)&&(!partOrderCodeDigits(item.naq)||!item.expectedAt);
  const supplierChanged=supplierName!==String(item.supplier||"").trim();
  const orderAt=date?new Date(`${date}T12:00:00`).toISOString():item.at;
  const sourcePart=parts.find(part=>String(part.id)===String(item.partId));
  const selectedSupplier=(sourcePart?.suppliers||[])
    .find(supplier=>String(supplier.name||"").trim()===supplierName);
  Object.assign(item,{
    naq:nextNaq,
    nao:partOrderCodeDigits(line.querySelector("[data-part-order-nao]").value),
    supplier:supplierName,
    ...(supplierChanged?{
      price:selectedSupplier?.price||"",
      currency:selectedSupplier?.currency||""
    }:{}),
    qty:qtyValue?Number(qtyValue):"",
    at:orderAt,
    expectedAt:startsDeliveryTerm?dateOneMonthAfter(new Date()):item.expectedAt||"",
    note:line.querySelector("[data-part-order-note]").value.trim()
  });

  try {
    await withButtonLoading($("saveOrderDetail"),"Ukládám…",async()=>{
      await enqueueCommit(saveOrdersNow);
      renderOrders();
      $("orderDetailDialog").close();
      currentOrderDetailKey=null;
      toast("Objednávka byla uložena.");
    });
  } catch(error) {
    Object.assign(item,previous);
    toast(`Objednávku se nepodařilo uložit. ${error.message}`);
  }
}

async function deleteOrderDetail() {
  const item=orderFromKey(currentOrderDetailKey);
  if(!item) return;
  const partName=item.partName||parts.find(part=>String(part.id)===String(item.partId))?.name||"objednávku";
  if(!confirm(`Opravdu smazat objednávku „${partName}“?`)) return;
  const previousIndex=orderItems.indexOf(item);
  const legacyKey=legacyOrderDeleteKey(item);
  if(item.id) orderDeletedIds.add(item.id);
  else orderDeletedLegacyKeys.add(legacyKey);
  orderItems=orderItems.filter(order=>order!==item);
  renderOrders();

  try {
    await withButtonLoading($("deleteOrderDetail"),"Mažu…",async()=>{
      await enqueueCommit(saveOrdersNow);
      $("orderDetailDialog").close();
      currentOrderDetailKey=null;
      toast("Objednávka byla smazána.");
    });
  } catch(error) {
    orderItems.splice(Math.max(0,previousIndex),0,item);
    if(item.id) orderDeletedIds.delete(item.id);
    else orderDeletedLegacyKeys.delete(legacyKey);
    renderOrders();
    toast(`Objednávku se nepodařilo smazat. ${error.message}`);
  }
}

let currentWishlistDetailPartId=null;
let wishlistDetailOriginalItems=[];

function openWishlistDetail(partId) {
  const dialog=$("wishlistDetailDialog");
  const host=$("wishlistDetailRequests");
  const template=$(host?.dataset.rowTemplate||"");
  if(!dialog||!host||!template) return;

  const requests=wishlistItems
    .filter(item=>String(item.partId)===String(partId))
    .slice()
    .sort((a,b)=>String(b.at||"").localeCompare(String(a.at||"")));
  if(!requests.length) return;

  const part=parts.find(item=>String(item.id)===String(partId));
  currentWishlistDetailPartId=String(partId);
  wishlistDetailOriginalItems=requests.map(item=>({...item}));
  $("wishlistDetailTitle").textContent=part?.name||requests[0].partName||"Wishlist";
  $("wishlistDetailPartId").textContent=String(part?.id||partId||"");
  host.replaceChildren();

  requests.forEach(request=>{
    const row=template.content.firstElementChild.cloneNode(true);
    const dateInput=row.querySelector("[data-part-wishlist-date]");
    const userSelect=row.querySelector("[data-part-wishlist-user]");
    row.querySelector("[data-part-wishlist-original]").value=JSON.stringify(request);
    row.querySelector(".part-wishlist-remove")?.remove();
    dateInput.value=partOrderDateValue(request.at);
    syncDatePlaceholderColor(dateInput);

    const user=String(request.user||"—");
    populateWishlistUserSelect(userSelect,user);
    host.append(row);
  });

  openDialog(dialog,dialog);
}

async function saveWishlistDetail() {
  const host=$("wishlistDetailRequests");
  const partId=currentWishlistDetailPartId;
  if(!host||!partId) return;

  const part=parts.find(item=>String(item.id)===partId);
  const next=[];
  const nextKeys=new Set();
  for(const row of host.children) {
    const date=row.querySelector("[data-part-wishlist-date]").value;
    const user=row.querySelector("[data-part-wishlist-user]").value.trim();
    if(!user) {
      toast("U každého požadavku Wishlistu vyber uživatele.");
      return;
    }
    let original=null;
    try { original=JSON.parse(row.querySelector("[data-part-wishlist-original]").value||"null"); } catch {}
    const item={
      ...(original||{}),
      id:original?.id||crypto.randomUUID?.()||`W-${Date.now()}-${Math.random().toString(16).slice(2)}`,
      at:date?new Date(`${date}T12:00:00`).toISOString():original?.at||new Date().toISOString(),
      user,
      partId,
      partName:part?.name||original?.partName||"",
      ...(part?{
        totalQty:total(part),
        locations:(part.locations||[]).map(location=>({
          rack:location.rack||"",box:location.box||"",qty:Number(location.qty)||0
        }))
      }:{})
    };
    const key=wishlistEventKey(item);
    if(nextKeys.has(key)) {
      toast("Stejný uživatel už má pro toto datum požadavek zadaný.");
      return;
    }
    nextKeys.add(key);
    next.push(item);
  }

  const previousItems=wishlistItems;
  const previousDeletedEvents=new Set(wishlistDeletedEventKeys);
  wishlistDetailOriginalItems.forEach(item=>{
    if(!nextKeys.has(wishlistEventKey(item))) wishlistDeletedEventKeys.add(wishlistEventKey(item));
  });
  wishlistItems=[...wishlistItems.filter(item=>String(item.partId)!==partId),...next];
  renderWishlist();

  try {
    await withButtonLoading($("saveWishlistDetail"),"Ukládám…",async()=>{
      await enqueueCommit(saveWishlistNow);
      $("wishlistDetailDialog").close();
      currentWishlistDetailPartId=null;
      wishlistDetailOriginalItems=[];
      toast("Wishlist byl uložen.");
    });
  } catch(error) {
    wishlistItems=previousItems;
    wishlistDeletedEventKeys=previousDeletedEvents;
    renderWishlist();
    toast(`Wishlist se nepodařilo uložit. ${error.message}`);
  }
}

async function deleteWishlistDetail() {
  const partId=currentWishlistDetailPartId;
  const button=$("deleteWishlistDetail");
  if(!partId||!button) return;
  const part=parts.find(item=>String(item.id)===partId);
  const partName=part?.name||$("wishlistDetailTitle")?.textContent||"položku";
  if(!confirm(`Opravdu smazat „${partName}“ z Wishlistu?`)) return;

  const previousItems=wishlistItems;
  const previousDeletedParts=new Set(wishlistDeletedPartIds);
  wishlistDeletedPartIds.add(partId);
  wishlistItems=wishlistItems.filter(item=>String(item.partId)!==partId);
  renderWishlist();
  try {
    await withButtonLoading(button,"Mažu…",async()=>{
      await enqueueCommit(saveWishlistNow);
      $("wishlistDetailDialog")?.close();
      currentWishlistDetailPartId=null;
      wishlistDetailOriginalItems=[];
      toast("Položka byla z Wishlistu smazána.");
    });
  } catch(error) {
    wishlistItems=previousItems;
    wishlistDeletedPartIds=previousDeletedParts;
    renderWishlist();
    toast(`Položku se nepodařilo smazat. ${error.message}`);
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
      const row=$("list-wishlist").content.firstElementChild.cloneNode(true);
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
      const row=$("list-wishlist-desktop").content.firstElementChild.cloneNode(true);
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
  const pendingMovements=movementRequests
    .filter(request=>request.status==="pending")
    .slice()
    .sort((a,b)=>String(a.requestedAt||"").localeCompare(String(b.requestedAt||"")));
  const activeWishlist=wishlistNotifications
    .filter(item=>item.status!=="resolved")
    .filter(item=>wishlistItems.some(wish=>String(wish.id)===String(item.wishlistItemId)))
    .slice()
    .sort((a,b)=>String(a.requestedAt||a.at||"").localeCompare(String(b.requestedAt||b.at||"")));
  const pending=[...pendingMovements,...activeWishlist]
    .sort((a,b)=>String(a.requestedAt||a.at||"").localeCompare(String(b.requestedAt||b.at||"")));
  if(notificationBatchActive) pendingMovements.forEach(request=>notificationBatchIds.add(request.id));

  const partsById=new Map(parts.map(part=>[part.id,part]));

  renderListInBatches(list,pending,request=>{
    if(request.kind==="wishlist") {
      return `
        <article class="user-row movement-request-row movement-request-row--wishlist" data-request-detail="${esc(request.partId)}" data-notification-id="${esc(request.id)}" tabindex="0" role="button" aria-label="Otevřít díl požadovaný do Wishlistu: ${esc(request.partName||"")}">
          <span class="user-row-info">
            <strong>Wishlist: ${esc(request.partName||"—")}</strong>
            <small>Požadavek od ${esc(request.requestedBy||"—")} · ${dateTimeText(request.requestedAt||request.at)}</small>
          </span>
        </article>`;
    }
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
    const part=partsById.get(request.partId);
    const location=part?.locations?.find(item=>
      String(item.rack||"").toLocaleLowerCase("cs-CZ")===String(request.location?.rack||"").toLocaleLowerCase("cs-CZ")&&
      String(item.box||"").toLocaleLowerCase("cs-CZ")===String(request.location?.box||"").toLocaleLowerCase("cs-CZ")
    );
    const remaining=location?Number(location.qty)||0:0;
    const operation=request.type==="in"?"Naskladnění":"Vyskladnění";
    return `
      <article class="user-row movement-request-row" data-request-detail="${esc(request.partId)}" data-request-id="${esc(request.id)}" tabindex="0" role="button" aria-label="Otevřít detail dílu ${esc(request.partName||"")}">
        <span class="user-row-info">
          <strong>${esc(request.partName||"—")}</strong>
          <small><span class="movement-request-light ${request.type==="in"?"movement-request-light--in":"movement-request-light--out"}" aria-hidden="true"></span>${operation} | ${esc(request.requestedBy||"—")} · ${dateTimeText(request.requestedAt)}</small>
          <small>${esc(formatLocation(request.location)||"—")} · ${delta} ${esc(request.unit||partUnit(part))} (nyní ${remaining} ${esc(request.unit||partUnit(part))})</small>
        </span>
      </article>`;
  },'<p class="muted">Žádná nová oznámení.</p>');

  const status=$("notificationsStatus");
  if(status) status.textContent="";
  updateNotificationBadge();
}

function updateNotificationBadge() {
  const button=$("notificationsBtn");
  const count=$("notificationsCount");
  const icon=$("notificationsIcon");
  if(!button||!count||!icon) return;
  const pending=movementRequests.filter(request=>request.status==="pending").length+
    wishlistNotifications.filter(item=>item.status!=="resolved"&&
      wishlistItems.some(wish=>String(wish.id)===String(item.wishlistItemId))).length;
  count.textContent=pending>99?"99+":String(pending);
  count.classList.toggle("hidden",pending===0);
  icon.src=pending>0||pushNotificationsEnabled?"assets/icons/bell-ring.svg":"assets/icons/bell.svg";
  button.classList.toggle("push-enabled",pushNotificationsEnabled);
  button.setAttribute("aria-label",pending?`Notifikace, čeká ${pending} oznámení`:"Notifikace");
}


