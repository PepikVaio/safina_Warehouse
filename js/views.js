// PŘEPÍNÁNÍ OBRAZOVEK
// =========================================================

function keyedTableColumns(table) {
  return [...table.querySelectorAll("thead th[data-column]")]
    .map(header=>header.dataset.column);
}

function keyedTableCells(columns,cells) {
  return columns
    .map(column=>`<td data-column="${esc(column)}">${cells[column]??""}</td>`)
    .join("");
}

function stockMobileImageMarkup(part) {
  const image=part.image
    ? `<img data-stock-image="${esc(part.image)}" alt="" loading="lazy">`
    : `<span class="stock-image-placeholder" aria-hidden="true"></span>`;
  return `<span class="stock-row-image">${image}</span>`;
}

function stockTableImageMarkup(part) {
  const image=part.image
    ? `<img data-stock-image="${esc(part.image)}" alt="" loading="lazy">`
    : `<span class="stock-image-placeholder" aria-hidden="true"></span>`;
  return `<span class="stock-table-image">${image}</span>`;
}

function wishlistImageMarkup(part) {
  const image=part?.image
    ? `<img data-stock-image="${esc(part.image)}" alt="" loading="lazy">`
    : `<span class="stock-image-placeholder" aria-hidden="true"></span>`;
  return `<span class="wishlist-row-image">${image}</span>`;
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

  if(view==="history"&&isReader()) {
    toast("Historie není pro roli Reader dostupná.");
    return;
  }
  if(view==="orders"&&isReader()) {
    toast("Objednávky nejsou pro roli Reader dostupné.");
    return;
  }

  document.querySelectorAll(".nav-btn").forEach(b=>{
    b.classList.toggle("active",b.dataset.view===view);
  });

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

function loadVisibleStockImages() {
  if(!stockImageObserver) {
    stockImageObserver=new IntersectionObserver(entries=>{
      entries.forEach(entry=>{
        if(!entry.isIntersecting) return;

        const image=entry.target;
        stockImageObserver.unobserve(image);

        let imageRequest=stockImageCache.get(image.dataset.stockImage);
        if(!imageRequest) {
          imageRequest=githubImageData(image.dataset.stockImage).catch(()=>null);
          stockImageCache.set(image.dataset.stockImage,imageRequest);
        }

        imageRequest.then(src=>{
          const imageWrap=image.closest(".stock-row-image, .stock-table-image, .wishlist-row-image");
          if(src) {
            image.src=src;
            imageWrap?.classList.add("has-image");
          } else {
            imageWrap?.classList.add("image-missing");
          }
        });
      });
    },{rootMargin:"180px"});
  }

  document.querySelectorAll("#partsList img[data-stock-image], #partsTable img[data-stock-image], #wishlistList img[data-stock-image]")
    .forEach(image=>stockImageObserver.observe(image));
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

  const mobileDevice=isMobileDevice();

  if(mobileDevice) {
    $("partsTable").innerHTML="";
    $("partsList").innerHTML=stockLoadMessage
      ? ""
      : filtered.map(p=>{
        const qty=total(p);
        const locationText=(p.locations||[])
          .map(formatLocation)
          .filter(Boolean)
          .join(" | ");
        const image=stockMobileImageMarkup(p);
        return `<article data-id="${esc(p.id)}" class="user-row stock-row ${selectedPartId===p.id?"selected":""}" tabindex="0" aria-label="${esc(p.name)}">
          ${image}
          <div class="user-row-info">
            <strong>${esc(p.name)}</strong>
            <small>${esc(p.id||"—")}</small>
            ${!isReader()&&locationText?`<small class="stock-row-location">${esc(locationText)}</small>`:""}
          </div>
          ${isReader()?"":`<strong class="stock-row-qty qty ${qty===0?"zero":""}">${qty} ks</strong>`}
        </article>`;
      }).join("")||'<p class="table-message">Žádné položky neodpovídají filtru.</p>';
  } else {
    $("partsList").innerHTML="";
    const columns=keyedTableColumns($("partsTable").closest("table"));
    $("partsTable").innerHTML=stockLoadMessage
      ? ""
      : filtered.map(p=>{
    const qty=total(p);
    const min=Number(p.minimumQty)||0;
    const s=p.suppliers?.[0]||{};

    const loc=(p.locations||[])
      .map(l=>`${esc(formatLocation(l))} (${Number(l.qty)||0})`)
      .join("<br>");

    const dates=(p.locations||[])
      .map(l=>dateText(l.stockedAt))
      .join("<br>")||"—";

    const cells={
      name:`<strong>${esc(p.name)}</strong><br><small>${esc(p.id)}</small>`,
      partNumber:esc(p.partNumber||"—"),
      qty:isReader()?"":`<span class="qty ${qty===0?"zero":""}">${qty} ks</span>`,
      minimum:String(min||"—"),
      location:isReader()?"":(loc||"—"),
      supplier:esc(s.name||"—"),
      price:esc(s.price||"—"),
      dates:isReader()?"":dates,
      image:stockTableImageMarkup(p)
    };

    return `<tr data-id="${esc(p.id)}" tabindex="0" class="${selectedPartId===p.id?"selected":""} ${!isReader()&&min>0&&qty<min?"below-minimum":""}">${keyedTableCells(columns,cells)}</tr>`;
  }).join("")||`<tr><td colspan="${columns.length}">Žádné položky neodpovídají filtru.</td></tr>`;
  }

  loadVisibleStockImages();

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
        qty:request.qty
      }))
    : [];

  const rows=[...historyItems,...pendingRows]
    .filter(h=>
      (f==="all"||h.type===f)&&
      [h.user,h.partName,h.partId,h.location,h.type]
        .join(" ")
        .toLocaleLowerCase("cs-CZ")
        .includes(q)
    )
    .slice()
    .reverse();

  const groupedRows=new Map();
  rows.forEach(item=>{
    const day=wishlistDateKey(item.at)||String(item.at||"");
    const movementKey=[day,item.partId||item.partName,item.type,item.status||""];
    if(item.type!=="out") movementKey.push(item.requestId||item.at);
    const key=movementKey.join("|");
    let group=groupedRows.get(key);
    if(!group) {
      group={...item,users:[],approvers:[],locations:new Map(),totalQty:0};
      groupedRows.set(key,group);
    }

    if(item.user&&!group.users.includes(item.user)) group.users.push(item.user);
    if(item.approvedBy&&!group.approvers.includes(item.approvedBy)) group.approvers.push(item.approvedBy);
    const location=formatLocationText(item.location)||"—";
    const locationKey=location.toLocaleLowerCase("cs-CZ");
    const locationGroup=group.locations.get(locationKey)||{label:location,qty:0};
    locationGroup.qty+=Number(item.qty)||0;
    group.locations.set(locationKey,locationGroup);
    group.totalQty+=Number(item.qty)||0;
  });
  const historyRows=[...groupedRows.values()].map(group=>({
    ...group,
    locations:[...group.locations.values()]
  }));

  const historyTable=$("historyTable");
  const historyList=$("historyList");

  if(isMobileDevice()) {
    historyTable.innerHTML="";
    historyList.innerHTML=historyRows.map(h=>{
      const movement=h.type==="in"?"Naskladnění":"Vyskladnění";
      const sign=h.type==="in"?"+":"−";
      const users=h.users.length?h.users.map(esc).join(", "):"—";
      const approvals=h.approvers.map(name=>`<small>Schválil: ${esc(name)}</small>`).join("");
      const locationSummary=h.locations.map(location=>
        `<span>${esc(location.label)} <strong>${sign}${location.qty} ks</strong></span>`
      ).join(" | ");
      return `<article class="user-row history-row ${h.status==="pending"?"movement-pending":""}">
        <time class="history-row-date">${esc(dateTimeText(h.at))}</time>
        <div class="history-row-main">
          <strong class="history-row-name">${esc(h.partName||"—")}</strong>
          <span class="history-row-movement history-row-movement--${h.type==="in"?"in":"out"}">${movement}<small>${users}</small>${approvals}</span>
          <span class="history-row-location">${locationSummary||`<span>— <strong>${sign}${h.totalQty} ks</strong></span>`}</span>
        </div>
      </article>`;
    }).join("")||'<p class="table-message">Historie je prázdná.</p>';
  } else {
    historyList.innerHTML="";
    const columns=keyedTableColumns(historyTable.closest("table"));
    historyTable.innerHTML=historyRows.map(h=>{
    const sign=h.type==="in"?"+":"−";
    const cells={
      date:dateTimeText(h.at),
      user:`${h.users.map(esc).join("<br>")||"—"}${h.approvers.map(name=>`<br><small>Schválil: ${esc(name)}</small>`).join("")}`,
      part:`${esc(h.partName)}<br><small>${esc(h.partId)}</small>`,
      movement:h.type==="in"?"Naskladnění":"Vyskladnění",
      location:h.locations.map(location=>`${esc(location.label)} <small>${sign}${location.qty} ks</small>`).join("<br>")||"—",
      qty:`<span class="qty">${sign}${h.totalQty} ks</span>`
    };
    return `<tr class="${h.status==="pending"?"movement-pending":""}">${keyedTableCells(columns,cells)}</tr>`;
    }).join("")||'<tr><td colspan="6">Historie je prázdná.</td></tr>';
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
  if(isMobileDevice()) {
    table.innerHTML="";
    list.innerHTML=groups.map(group=>{
      const part=parts.find(candidate=>candidate.id===group.partId);
      const itemLocations=part
        ? (part.locations||[])
        : (Array.isArray(group.locations)?group.locations:[]);
      const requests=group.requests.map(request=>
        `<div class="wishlist-request"><span>${esc(dateText(wishlistDateKey(request.at))||"—")}</span><span>${esc(request.user||"—")}</span></div>`
      ).join("");
      const quantity=part?total(part):group.totalQty;
      const locationRows=isReader()?"":itemLocations.length
        ? itemLocations.map(location=>{
            const label=formatLocation(location)||"—";
            return `<div class="wishlist-location"><span>${esc(label)}</span><strong>${Number(location.qty)||0} ks</strong></div>`;
          }).join("")
        : `<div class="wishlist-location"><span>${esc(formatLocationText(group.location)||"—")}</span><strong>${group.totalQty==null?"—":`${Number(group.totalQty)||0} ks`}</strong></div>`;

      return `<article class="user-row wishlist-row ${selectedPartId===group.partId?"selected":""}" data-id="${esc(group.partId)}" tabindex="0" aria-label="Otevřít detail ${esc(part?.name||group.partName||"")}">
        ${wishlistImageMarkup(part)}
        <div class="user-row-info">
          <strong>${esc(part?.name||group.partName||"—")}</strong>
        </div>
        <div class="wishlist-side">
          ${isReader()?"":`<strong class="wishlist-total">${quantity==null?"—":`${Number(quantity)||0} ks`}</strong>`}
          <div class="wishlist-requests">${requests}</div>
        </div>
        ${isReader()?"":`<div class="wishlist-locations">${locationRows}</div>`}
      </article>`;
    }).join("")||'<p class="table-message">Wishlist je prázdný.</p>';
  } else {
    list.innerHTML="";
    const columns=keyedTableColumns(table.closest("table"));
    table.innerHTML=groups.map(group=>{
    const part=parts.find(candidate=>candidate.id===group.partId);
    const itemLocations=part
      ? (part.locations||[])
      : (Array.isArray(group.locations)?group.locations:[]);
    const locations=itemLocations.length
      ? itemLocations.map(location=>
          `${esc(formatLocation(location))} (${Number(location.qty)||0})`
        ).join("<br>")
      : esc(part?"—":formatLocationText(group.location)||"—");
    const totalQty=part?total(part):group.totalQty;

    const cells={
      date:group.requests.map(request=>dateTimeText(request.at)).join("<br>"),
      user:group.requests.map(request=>esc(request.user||"—")).join("<br>"),
      name:esc(part?.name||group.partName||"—"),
      totalQty:isReader()?"":`<span class="qty">${totalQty==null?"—":`${Number(totalQty)||0} ks`}</span>`,
      location:isReader()?"":(locations||"—")
    };

    return `<tr data-id="${esc(group.partId)}" class="${selectedPartId===group.partId?"selected":""}">${keyedTableCells(columns,cells)}</tr>`;
    }).join("")||'<tr><td colspan="5">Wishlist je prázdný.</td></tr>';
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

  list.innerHTML=pending.map(request=>{
    const part=parts.find(candidate=>candidate.id===request.partId);
    let remaining=part?total(part):0;
    for(const item of pending) {
      if(item.partId!==request.partId) continue;
      remaining+=item.type==="in"?(Number(item.qty)||0):-(Number(item.qty)||0);
      if(item.id===request.id) break;
    }
    const qty=Number(request.qty)||0;
    const delta=request.type==="in"?`+${qty}`:`−${qty}`;
    const remainder=Number.isFinite(remaining)?Math.max(0,remaining):0;
    const operation=request.type==="in"?"Naskladnění":"Vyskladnění";
    return `
      <article class="user-row movement-request-row" data-request-detail="${esc(request.partId)}" data-request-id="${esc(request.id)}" tabindex="0" role="button" aria-label="Otevřít detail dílu ${esc(request.partName||"")}">
        <span class="user-row-info">
          <strong>${esc(request.partName||"—")}</strong>
          <small><span class="movement-request-light ${request.type==="in"?"movement-request-light--in":"movement-request-light--out"}" aria-hidden="true"></span>${operation} | ${esc(request.requestedBy||"—")} · ${dateTimeText(request.requestedAt)}</small>
          <small>${esc(formatLocation(request.location)||"—")} · ${delta} ks (celkem zůstane ${Math.max(0,remainder)} ks)</small>
        </span>
      </article>`;
  }).join("")||'<p class="muted">Žádné pohyby nečekají na schválení.</p>';

  const status=$("notificationsStatus");
  if(status) status.textContent="";
  setSaveButtonState($("saveNotifications"),pending.length>0);
  updateNotificationBadge();
}

function updateNotificationBadge() {
  const button=$("notificationsBtn");
  const count=$("notificationsCount");
  const icon=$("notificationsIcon");
  if(!button||!count||!icon) return;
  const pending=canReviewMovementRequests()
    ? movementRequests.filter(request=>request.status==="pending").length
    : 0;
  count.textContent=pending>99?"99+":String(pending);
  count.classList.toggle("hidden",pending===0);
  icon.src=pending>0||pushNotificationsEnabled?"assets/icons/bell-ring.svg":"assets/icons/bell.svg";
  button.classList.toggle("push-enabled",pushNotificationsEnabled);
  button.setAttribute("aria-label",pending?`Notifikace, čeká ${pending} požadavků`:"Notifikace");
}


