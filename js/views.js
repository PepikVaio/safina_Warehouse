// PŘEPÍNÁNÍ OBRAZOVEK
// =========================================================

function keyedTableCells(table,cells) {
  return [...table.querySelectorAll("thead th[data-column]")]
    .map(header=>`<td>${cells[header.dataset.column]??""}</td>`)
    .join("");
}

function switchView(view) {
  if(!hasActiveAccess()) {
    openSettings();
    return;
  }

  if((view==="in"||view==="out")&&!requireWriter()) {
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
    in: "receiptView",
    out: "issueView",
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
    in:{
      eyebrow:"PŘÍJEM MATERIÁLU",
      title:"Příjem",
      description:"Vyber díl a umístění, kam materiál ukládáš."
    },
    out:{
      eyebrow:"VÝDEJ MATERIÁLU",
      title:"Výdej",
      description:"Vyber díl a umístění, odkud materiál vydáváš."
    },
    history:{
      eyebrow:"SKLADOVÁ EVIDENCE",
      title:"Historie pohybů",
      description:"Přehled zaznamenaných příjmů a výdejů ve skladu."
    },
    wishlist:{
      eyebrow:"POŽADAVKY NA DOPLNĚNÍ",
      title:"Wishlist",
      description:"Seznam dílů požadovaných k doplnění skladu."
    }
  }[view];

  $("pageEyebrow").textContent=pageCopy.eyebrow;
  $("pageTitle").textContent=pageCopy.title;
  $("pageDescription").textContent=pageCopy.description;

  if(view==="in"||view==="out") {
    movementMode=view;

    movementElement("eyebrow").textContent=
      view==="in" ? "PŘÍJEM MATERIÁLU" : "VÝDEJ MATERIÁLU";

    movementElement("title").textContent=
      view==="in" ? "Příjem" : "Výdej";

    movementElement("description").textContent=
      view==="in"
        ? "Vyber díl a umístění, kam materiál ukládáš."
        : "Vyber díl a umístění, odkud materiál vydáváš.";

    movementElement("submit").textContent=
      view==="in" ? "Potvrdit příjem" : "Potvrdit výdej";

    movementElement("part").innerHTML=
      '<option value="">Vyber náhradní díl</option>'+
      parts.map(p=>
        `<option value="${esc(p.id)}">${esc(p.name)} (${esc(p.id)})</option>`
      ).join("");

    movementElement("part").value=selectedPartId||"";

    updateMovementLocations(view);
  }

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

  const table=$("partsTable").closest("table");

  $("partsTable").innerHTML=stockLoadMessage
    ? ""
    : filtered.map(p=>{
    const qty=total(p);
    const min=Number(p.minimumQty)||0;
    const s=p.suppliers?.[0]||{};

    const loc=(p.locations||[])
      .map(l=>`${esc(l.rack)} / ${esc(l.box)} (${Number(l.qty)||0})`)
      .join("<br>");

    const dates=(p.locations||[])
      .map(l=>dateText(l.stockedAt))
      .join("<br>")||"—";

    const cells={
      name:`<strong>${esc(p.name)}</strong><br><small>${esc(p.id)}</small>`,
      partNumber:esc(p.partNumber||"—"),
      qty:`<span class="qty ${qty===0?"zero":""}">${qty} ks</span>`,
      minimum:String(min||"—"),
      location:loc||"—",
      supplier:esc(s.name||"—"),
      price:esc(s.price||"—"),
      dates
    };

    return `<tr data-id="${esc(p.id)}" class="${selectedPartId===p.id?"selected":""} ${min>0&&qty<min?"below-minimum":""}">${keyedTableCells(table,cells)}</tr>`;
  }).join("")||'<tr><td colspan="8">Žádné položky neodpovídají filtru.</td></tr>';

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

  const rows=historyItems
    .filter(h=>
      (f==="all"||h.type===f)&&
      [h.user,h.partName,h.partId,h.location,h.type]
        .join(" ")
        .toLocaleLowerCase("cs-CZ")
        .includes(q)
    )
    .slice()
    .reverse();

  const table=$("historyTable").closest("table");
  $("historyTable").innerHTML=rows.map(h=>{
    const cells={
      date:dateTimeText(h.at),
      user:esc(h.user||"—"),
      part:`${esc(h.partName)}<br><small>${esc(h.partId)}</small>`,
      movement:h.type==="in"?"Naskladnění":"Vyskladnění",
      location:esc(h.location),
      qty:`<span class="qty">${h.type==="in"?"+":"−"}${h.qty} ks</span>`
    };
    return `<tr>${keyedTableCells(table,cells)}</tr>`;
  }).join("")||'<tr><td colspan="6">Historie je prázdná.</td></tr>';
}


// =========================================================
// WISHLIST
// =========================================================

function renderWishlist() {
  const table=$("wishlistTable");
  if(!table) return;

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

  const tableElement=table.closest("table");
  table.innerHTML=[...grouped.values()].map(group=>{
    const part=parts.find(candidate=>candidate.id===group.partId);
    const itemLocations=part
      ? (part.locations||[])
      : (Array.isArray(group.locations)?group.locations:[]);
    const locations=itemLocations.length
      ? itemLocations.map(location=>
          `${esc(location.rack||"")} / ${esc(location.box||"")} (${Number(location.qty)||0})`
        ).join("<br>")
      : esc(part?"—":group.location||"—");
    const totalQty=part?total(part):group.totalQty;

    const cells={
      date:group.requests.map(request=>dateTimeText(request.at)).join("<br>"),
      user:group.requests.map(request=>esc(request.user||"—")).join("<br>"),
      name:esc(part?.name||group.partName||"—"),
      totalQty:`<span class="qty">${totalQty==null?"—":`${Number(totalQty)||0} ks`}</span>`,
      location:locations||"—"
    };

    return `<tr data-id="${esc(group.partId)}" class="${selectedPartId===group.partId?"selected":""}">${keyedTableCells(tableElement,cells)}</tr>`;
  }).join("")||'<tr><td colspan="5">Wishlist je prázdný.</td></tr>';
}


