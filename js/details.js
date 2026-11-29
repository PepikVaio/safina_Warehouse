// DETAIL NÁHRADNÍHO DÍLU
// =========================================================

let detailReturnToScanner=false;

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
    notifications.showModal();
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
    notifications.showModal();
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

  const image=p.image
    ? `<img class="detail-image" id="detailImage" alt="${esc(p.name)}">`
    : "";

  const locationRows=p.locations||[];

  $("detailContent").innerHTML=`
    <div class="detail-top">
      ${image}

      <div>
        <p><strong>Interní ID:</strong> ${esc(p.id)}</p>
        <p><strong>Objednací číslo:</strong> ${esc(p.partNumber||"—")}</p>
        ${isReader()?"":`<p><strong>Celkové množství:</strong> ${qty} ks</p>`}
        <p><strong>Minimální množství:</strong> ${min||"—"}</p>

        ${!isReader()&&min>0&&qty<min?'<p class="warning-text">Pod minimálním množstvím</p>':""}

        <p><strong>Interní karta:</strong> ${esc(p.internalCard||"—")}</p>
        <p><strong>Středisko:</strong> ${esc(p.costCenter||"—")}</p>
        <p><strong>Zařízení:</strong> ${esc(p.machine||"—")}</p>
        <p><strong>Poznámka:</strong> ${esc(p.note||"—")}</p>
      </div>
    </div>

    <h3>Dodavatelé</h3>

    <ul>
      ${(p.suppliers||[])
        .map(s=>`<li>${esc(s.name)} – ${esc(s.price)}</li>`)
        .join("")||"<li>—</li>"}
    </ul>

    ${isReader()?"":`<h3>Umístění</h3>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th data-column="location">Umístění</th>
            <th data-column="qty">Množství</th>
            <th data-column="date">Datum naskladnění</th>
          </tr>
        </thead>
        <tbody id="detailLocations"></tbody>
      </table>
    </div>`}
  `;

  if(!isReader()) {
    const locationColumns=keyedTableColumns($("detailLocations").closest("table"));
    $("detailLocations").innerHTML=locationRows.map(location=>{
      const cells={
        location:`${esc(location.rack)} / ${esc(location.box)}`,
        qty:`${Number(location.qty)||0} ks`,
        date:dateText(location.stockedAt)
      };
      return `<tr>${keyedTableCells(locationColumns,cells)}</tr>`;
    }).join("")||'<tr><td colspan="3">Zatím bez umístění.</td></tr>';
  }

  $("detailEdit").classList.toggle("hidden",!isWriter());
  $("detailEdit").disabled=!isWriter();
  $("detailStockIn").classList.toggle("hidden",!canRequestMovement());
  $("detailStockOut").classList.toggle("hidden",!canRequestMovement());
  $("detailStockIn").disabled=!canRequestMovement();
  $("detailStockOut").disabled=!canRequestMovement();

  $("detailDialog").showModal();

  if(p.image) {
    githubImageData(p.image).then(src=>{
      const el=$("detailImage");
      if(el) el.src=src;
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


