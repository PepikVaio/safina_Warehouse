// Obsluha událostí aplikace
// =========================================================

// UDÁLOSTI
// =========================================================

function bind() {
  const brandMark=$("brandMark");
  if(brandMark) {
    brandMark.addEventListener("click",()=>window.location.reload());
  }

  const on=(id,event,fn)=>{
    const el=$(id);
    if(el) el.addEventListener(event,fn);
  };

  const selectableRowSelector=".selectable-row[data-id], .selectable-row[data-history-key]";

  const rowPartId=row=>row?.dataset.partId||row?.dataset.id||"";

  const selectListRow=(row,focus=true)=>{
    if(!row) return;
    const partId=rowPartId(row);
    if(partId) selectedPartId=partId;
    selectedHistoryKey=row.dataset.historyKey||null;
    document.querySelectorAll(".selectable-row.selected")
      .forEach(selectedRow=>selectedRow.classList.remove("selected"));
    row.classList.add("selected");
    if(focus) {
      row.focus({preventScroll:true});
      row.scrollIntoView({block:"nearest"});
    }
  };

  const handlePartRowClick=(e)=>{
    const stockImage=e.target.closest("#partsTable .stock-table-image img[data-stock-image], #partsList .stock-row-image img[data-stock-image]");
    if(stockImage) {
      const imageRow=stockImage.closest("[data-id]");
      if(imageRow) {
        e.preventDefault();
        e.stopPropagation();
        void openStockImage(imageRow.dataset.id);
      }
      return;
    }

    const row=e.target.closest(selectableRowSelector);
    if(!row) return;

    const id=rowPartId(row);
    const mobileDetailItem=isMobileDevice()&&row.matches(".stock-row, .wishlist-row, .history-row");
    if(mobileDetailItem) {
      lastPartTap={id:null,at:0};
      selectListRow(row,false);
      if(id) showDetail(id);
      return;
    }

    const tapKey=row.dataset.historyKey?`history:${row.dataset.historyKey}`:`part:${id||row.rowIndex}`;
    const now=Date.now();
    if(lastPartTap.id===tapKey&&now-lastPartTap.at<850) {
      lastPartTap={id:null,at:0};
      if(id) showDetail(id);
    } else {
      lastPartTap={id:tapKey,at:now};
      selectListRow(row);
    }
  };

  const handleListKeydown=e=>{
    const current=e.target.closest(selectableRowSelector);
    if(!current) return;

    if(e.key==="ArrowDown"||e.key==="ArrowUp") {
      e.preventDefault();
      const container=current.closest("#partsTable, #partsList, #wishlistTable, #wishlistList, #historyTable, #historyList");
      const rows=[...container.querySelectorAll(selectableRowSelector)];
      const index=rows.indexOf(current);
      const next=rows[index+(e.key==="ArrowDown"?1:-1)];
      if(next) selectListRow(next);
    } else if(e.key==="Enter"||e.key===" ") {
      e.preventDefault();
      selectListRow(current,false);
      const id=rowPartId(current);
      if(id) showDetail(id);
    }
  };

  ["partsTable","partsList","wishlistTable","wishlistList","historyTable","historyList"]
    .forEach(id=>on(id,"keydown",handleListKeydown));

  // Přihlášení a profil
  on("settingsBtn","click",openSettings);
  on("userManagementBtn","click",()=>openUsers("list"));
  on("notificationsBtn","click",()=>openNotifications());
  on("closeNotifications","click",cancelNotifications);
  on("closeNotifications2","click",cancelNotifications);
  on("notificationsList","click",e=>{
    const detail=e.target.closest("[data-request-detail]");
    if(!detail) return;
    const id=detail.dataset.requestDetail;
    if(!parts.some(part=>part.id===id)) return;
    selectedNotificationMovementRequestId=detail.dataset.requestId||null;
    returnToNotificationsAfterDetail=true;
    $("notificationsDialog")?.close();
    requestAnimationFrame(()=>showDetail(id));
  });
  on("notificationsList","keydown",e=>{
    const detail=e.target.closest("[data-request-detail]");
    if(!detail||(e.key!=="Enter"&&e.key!==" ")) return;
    e.preventDefault();
    detail.click();
  });
  on("saveNotifications","click",saveNotifications);
  on("pushNotificationToggle","click",togglePushNotifications);
  on("notificationsDialog","cancel",()=>{
    discardNotificationChanges();
  });

  on("listUsersBtn","click",()=>openUsers("list"));
  on("addUserBtn","click",()=>openUsers("add"));

  on("logoutBtn","click",logout);
  on("settingsForm","submit",saveSettings);
  window.addEventListener("online",()=>{
    if(movementSavePending&&!movementSaveRunning) {
      void flushMovementSaves();
    }
  });
  window.addEventListener("beforeunload",e=>{
    if(movementSavePending||movementSaveRunning||movementRequestApprovalPending.size) {
      e.preventDefault();
      e.returnValue="";
    }
  });

  on("closeSettings","click",()=>$("settingsDialog")?.close());
  on("closeSettings2","click",()=>$("settingsDialog")?.close());
  on("cancelSettings","click",()=>$("settingsDialog")?.close());

  // Seznam uživatelů
  on("closeUsers","click",closeUsersDialog);
  on("closeUsersList","click",closeUsersDialog);

  // Přidání uživatele
  on("userForm","submit",saveUser);
  on("closeAddUser","click",()=>$("addUserDialog")?.close());
  on("closeAddUser2","click",()=>$("addUserDialog")?.close());
  on("githubTokenLink","click",copyNewUserTokenName);

  on("copyInvite","click",shareInviteLink);
  on("copyInviteOnly","click",copyInviteLink);
  on("saveInvite","click",saveInvite);
  on("closeInvite","click",()=>$("inviteDialog")?.close());
  on("closeInviteFooter","click",()=>$("inviteDialog")?.close());
  on("closeSendInvite","click",()=>$("sendInviteDialog")?.close());

  // Karty náhradních dílů
  on("newPartBtn","click",()=>openPart());

  on("closeDialog","click",()=>$("partDialog")?.close());
  on("cancelPart","click",()=>$("partDialog")?.close());
  on("partForm","submit",savePart);
  on("partDialog","close",reopenNotificationsAfterPartEdit);
  on("deletePartButton","click",()=>deletePartFromForm());

  on("addSupplier","click",()=>addSupplierRow());
  on("addPartOrder","click",()=>addPartOrderRow());
  on("addPartWishlist","click",()=>addPartWishlistRow());
  on("partImage","change",previewImage);
  on("partTags","input",event=>{
    const input=event.currentTarget;
    const value=input.value.toLocaleLowerCase("cs-CZ");
    if(value===input.value) return;
    const cursor=input.selectionStart;
    input.value=value;
    if(cursor!==null) input.setSelectionRange(cursor,cursor);
  });

  // Vyhledávání, filtry a QR skener
  on("searchInput","input",()=>{
    clearTimeout(stockSearchTimer);
    stockSearchTimer=setTimeout(()=>{
      const activeView=document.querySelector("#appView .view:not(.hidden)")?.id;
      if(activeView==="stockView") render();
      else if(activeView==="wishlistView") renderWishlist();
      else if(activeView==="historyView") renderHistory();
      else if(activeView==="ordersView") renderOrders();
    },300);
  });
  on("stockFilter","change",render);
  on("wishlistFilter","change",renderWishlist);
  on("takePhotoBtn","click",openQrScanner);
  on("mobileTakePhotoBtn","click",openQrScanner);
  on("partsTable","click",handlePartRowClick);
  on("partsList","click",handlePartRowClick);
  on("wishlistTable","click",handlePartRowClick);
  on("wishlistList","click",handlePartRowClick);
  on("historyTable","click",handlePartRowClick);
  on("historyList","click",handlePartRowClick);
  on("ordersList","change",saveOrderField);
  on("ordersTable","change",saveOrderField);

  document.querySelectorAll(".nav-btn[data-view]").forEach(button=>{
    button.addEventListener("click",()=>switchView(button.dataset.view));
  });
  moveMobileNavIndicator("stock");

  // Příjem a výdej
  on("closeReceiptDialog","click",()=>movementElement("dialog","in").close());
  on("closeIssueDialog","click",()=>movementElement("dialog","out").close());
  on("receiptDialog","close",()=>{movementReturnToScanner=false;});
  on("issueDialog","close",()=>{movementReturnToScanner=false;});

  ["in","out"].forEach(mode=>{
    const form=movementElement("form",mode);
    const cancel=movementElement("cancel",mode);
    const part=movementElement("part",mode);
    const location=movementElement("location",mode);

    if(form) {
      form.addEventListener("submit",e=>saveMovement(e,mode));
    }

    if(cancel) {
      cancel.addEventListener("click",()=>movementElement("dialog",mode).close());
    }

    if(part) {
      part.addEventListener("change",()=>{
        if(mode==="in") {
          $("receiptQty").value="";
          $("receiptNewLocationSectionHost")?.replaceChildren();
          $("receiptNewLocationSectionHost")?.classList.add("hidden");
        }
        updateMovementLocations(mode);
      });
    }

    if(location) {
      location.addEventListener("change",()=>updateMovementEntryFields(mode));
    }
  });

  // Detail dílu
  on("closeDetail","click",closeDetailDialog);
  on("detailClose2","click",closeDetailDialog);
  on("detailDialog","close",reopenNotificationsAfterDetail);
  on("detailImage","click",openDetailImage);
  on("detailImage","keydown",e=>{
    if(e.key!=="Enter"&&e.key!==" ") return;
    e.preventDefault();
    openDetailImage();
  });
  on("closeDetailImage","click",()=>$("detailImageDialog")?.close());
  on("closeDetailImageFooter","click",()=>$("detailImageDialog")?.close());

  on("detailEdit","click",()=>{
    if(!requirePermission("editParts")) return;
    const id=currentDetailId;
    notificationRequestToApproveOnPartSave=selectedNotificationMovementRequestId;
    selectedNotificationMovementRequestId=null;
    returnToNotificationsAfterPartEdit=returnToNotificationsAfterDetail;
    returnToNotificationsAfterDetail=false;
    $("detailDialog")?.close();
    openPart(id);
  });

  on("detailStockIn","click",()=>openMovementFromDetail("in"));
  on("detailStockOut","click",()=>openMovementFromDetail("out"));
  on("detailAddToOrders","click",addToOrders);
  on("detailWishlist","click",addToWishlist);

  // Tisk QR štítku
on("detailPrint","click",()=>showPrint(currentDetailId));

on("closePrint","click",closePrintDialog);
on("closePrint2","click",closePrintDialog);

on("printBtn","click",printLabel);


  // Historie
  on("historyFilterToggle","click",toggleHistoryFilter);
  on("historyFilterApply","click",applyHistoryFilter);
  on("historyFilterClear","click",clearHistoryFilter);
  document.addEventListener("click",event=>{
    if(!event.target.closest?.("#historyFilterControl")) closeHistoryFilter();
  });
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape") closeHistoryFilter();
  });
}

