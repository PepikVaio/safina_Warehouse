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

  document.addEventListener("click",event=>{
    if(isMobileDevice()) return;
    const cell=event.target.closest(".table-wrap td");
    if(!cell||event.target.closest("button, input, select, textarea, a")) {
      selectDesktopCopyCell(null);
      return;
    }
    selectDesktopCopyCell(cell);
    window.getSelection()?.removeAllRanges();
  },true);

  document.addEventListener("copy",event=>{
    if(isMobileDevice()||!selectedDesktopCopyCell?.isConnected||window.getSelection()?.toString()) return;
    const value=selectedDesktopCopyCell.innerText.trim();
    if(!value) return;
    event.clipboardData?.setData("text/plain",value);
    event.preventDefault();
  });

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
        if(canOpenListRow(imageRow)) void openStockImage(imageRow.dataset.id);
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
      if(id&&canOpenListRow(row)) showDetail(id);
      return;
    }

    const clickedCell=e.target.closest("td");
    const cellKey=!isMobileDevice()&&clickedCell?`:cell:${clickedCell.cellIndex}`:"";
    const tapKey=(row.dataset.historyKey?`history:${row.dataset.historyKey}`:`part:${id||row.rowIndex}`)+cellKey;
    const now=Date.now();
    if(lastPartTap.id===tapKey&&now-lastPartTap.at<LIST_DOUBLE_CLICK_MS) {
      lastPartTap={id:null,at:0};
      if(id&&canOpenListRow(row)) showDetail(id);
    } else {
      lastPartTap={id:tapKey,at:now};
      selectListRow(row);
    }
  };

  const handleWishlistRowClick=e=>{
    const row=e.target.closest(selectableRowSelector);
    if(!row) return;
    const id=rowPartId(row);
    if(isMobileDevice()) {
      selectListRow(row,false);
      if(id&&canOpenListRow(row)) openWishlistDetail(id);
      return;
    }

    const clickedCell=e.target.closest("td");
    const cellKey=clickedCell?`:cell:${clickedCell.cellIndex}`:"";
    const tapKey=`wishlist:${id||row.rowIndex}${cellKey}`;
    const now=Date.now();
    if(lastPartTap.id===tapKey&&now-lastPartTap.at<LIST_DOUBLE_CLICK_MS) {
      lastPartTap={id:null,at:0};
      if(id&&canOpenListRow(row)) openWishlistDetail(id);
    } else {
      lastPartTap={id:tapKey,at:now};
      selectListRow(row);
    }
  };

  const handleListKeydown=e=>{
    const current=e.target.closest(selectableRowSelector);
    if(!current) return;

    if(!isMobileDevice()&&current.matches("tr.selectable-row")&&
      ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"].includes(e.key)) {
      const nextCell=adjacentDesktopTableCell(current,e.key);
      e.preventDefault();
      if(nextCell) {
        const nextRow=nextCell.closest("tr");
        selectListRow(nextRow);
        selectDesktopCopyCell(nextCell);
      }
    } else if(e.key==="ArrowDown"||e.key==="ArrowUp") {
      e.preventDefault();
      const container=current.closest("#partsTable, #partsList, #wishlistTable, #wishlistList, #historyTable, #historyList");
      const rows=[...container.querySelectorAll(selectableRowSelector)];
      const index=rows.indexOf(current);
      const next=rows[index+(e.key==="ArrowDown"?1:-1)];
      if(next) selectListRow(next);
    } else if(e.key==="Enter"||e.key===" ") {
      e.preventDefault();
      if(!canOpenListRow(current)) return;
      selectListRow(current,false);
      const id=rowPartId(current);
      if(id) {
        if(current.closest("#wishlistTable, #wishlistList")) openWishlistDetail(id);
        else showDetail(id);
      }
    }
  };

  ["partsTable","partsList","wishlistTable","wishlistList","historyTable","historyList"]
    .forEach(id=>on(id,"keydown",handleListKeydown));

  // Přihlášení a profil
  on("settingsBtn","click",openSettings);
  on("userManagementBtn","click",()=>openUsers("list"));
  on("notificationsBtn","click",()=>openNotifications());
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

  // Přidání uživatele
  on("userForm","submit",saveUser);
  on("githubTokenLink","click",copyNewUserTokenName);

  on("copyInvite","click",shareInviteLink);
  on("copyInviteOnly","click",copyInviteLink);
  on("saveInvite","click",saveInvite);
  // Karty náhradních dílů
  on("newPartBtn","click",()=>openPart());

  on("partForm","submit",savePart);
  on("partDialog","close",reopenNotificationsAfterPartEdit);
  on("deletePartButton","click",()=>deletePartFromForm());
  on("partNote","input",fitPartNote);
  on("partCatalogsBtn","click",openCatalogManager);
  on("catalogCategory","change",()=>{
    discardPendingCatalogItemForCategoryChange();
    catalogEditingCategory=null;
    catalogEditingIndex=null;
    $("catalogSearch").value="";
    renderCatalogManagerCategory();
  });
  on("catalogSearch","input",filterCatalogManagerItems);
  on("addCatalogItem","click",addCatalogManagerItem);
  on("catalogManagerItems","click",handleCatalogManagerItemAction);
  on("catalogManagerItems","input",updateCatalogManagerInlineValue);
  on("saveCatalogManager","click",saveCatalogManager);
  on("catalogManagerDialog","close",discardCatalogManagerDraft);

  on("addSupplier","click",()=>addSupplierRow());
  on("addPartOrder","click",()=>addPartOrderRow());
  on("addPartWishlist","click",()=>addPartWishlistRow());
  on("partImage","change",previewImage);
  on("partCostCenter","change",()=>{
    requestAnimationFrame(()=>{
      updatePartCatalogPlaceholder("partCostCenter");
    });
  });
  on("partMachine","change",()=>requestAnimationFrame(()=>updatePartCatalogPlaceholder("partMachine")));
  on("partType","change",event=>{
    updatePartCatalogPlaceholder("partType");
    const selected=event.currentTarget.selectedOptions[0];
    if(selected?.dataset.internalCard) $("partCard").value=selected.dataset.internalCard;
  });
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
  on("wishlistFilter","change",renderWishlist);
  on("takePhotoBtn","click",openQrScanner);
  on("mobileTakePhotoBtn","click",openQrScanner);
  on("partsTable","click",handlePartRowClick);
  on("partsList","click",handlePartRowClick);
  on("wishlistTable","click",handleWishlistRowClick);
  on("wishlistList","click",handleWishlistRowClick);
  on("historyTable","click",handlePartRowClick);
  on("historyList","click",handlePartRowClick);
  on("ordersList","click",handleOrderListClick);
  on("ordersTable","click",handleOrderListClick);
  on("ordersList","keydown",handleOrderListKeydown);
  on("ordersTable","keydown",handleOrderListKeydown);
  on("orderDetailForm","submit",saveOrderDetail);
  on("saveOrderDetail","click",saveOrderDetail);
  on("deleteOrderDetail","click",deleteOrderDetail);
  on("orderDetailReceive","click",()=>openMovementFromDetail("in","order"));
  on("saveWishlistDetail","click",saveWishlistDetail);
  on("deleteWishlistDetail","click",deleteWishlistDetail);
  on("wishlistDetailIssue","click",()=>{
    const partId=currentWishlistDetailPartId;
    if(!partId||!requireMovementAccess()) return;
    currentDetailId=partId;
    detailReturnToScanner=false;
    $("wishlistDetailDialog")?.close();
    requestAnimationFrame(()=>openMovementFromDetail("out","wishlist"));
  });
  on("orderDetailDialog","close",()=>{currentOrderDetailKey=null;});
  document.querySelectorAll(".nav-btn[data-view]").forEach(button=>{
    button.addEventListener("click",()=>switchView(button.dataset.view));
  });
  moveMobileNavIndicator("stock");

  // Příjem a výdej
  on("receiptDialog","close",()=>{movementReturnToScanner=false;movementSource="";movementOrderRef="";});
  on("issueDialog","close",()=>{movementReturnToScanner=false;movementSource="";movementOrderRef="";});

  ["in","out"].forEach(mode=>{
    const form=movementElement("form",mode);
    const part=movementElement("part",mode);
    const location=movementElement("location",mode);

    if(form) {
      form.addEventListener("submit",e=>saveMovement(e,mode));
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
  on("detailDialog","close",reopenNotificationsAfterDetail);
  on("detailImage","click",openDetailImage);
  on("detailImage","keydown",e=>{
    if(e.key!=="Enter"&&e.key!==" ") return;
    e.preventDefault();
    openDetailImage();
  });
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

on("printBtn","click",printLabel);


  // Historie
  document.addEventListener("click",event=>{
    const closeButton=event.target.closest?.("[data-close-dialog]");
    if(closeButton) {
      event.preventDefault();
      closeDialog(closeButton.dataset.closeDialog,closeButton.dataset.closeAction||"");
      return;
    }

    const filterButton=event.target.closest?.("[data-filter-toggle], [data-filter-close], [data-filter-apply], [data-filter-clear]");
    if(filterButton) {
      const view=filterButton.closest("[data-filter-view]")?.dataset.filterView;
      if(filterButton.hasAttribute("data-filter-toggle")) toggleListFilter(view);
      else if(filterButton.hasAttribute("data-filter-close")) closeListFilter(view);
      else if(filterButton.hasAttribute("data-filter-clear")) clearListFilter(view);
      else applyListFilter(view);
      return;
    }

    document.querySelectorAll("[data-filter-toggle]").forEach(toggle=>{
      const control=toggle.closest("[data-filter-view]");
      if(!control) return;
      if(!control.contains(event.target)) closeListFilter(control.dataset.filterView);
    });
  });
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape") closeAllListFilters();
  });
}

