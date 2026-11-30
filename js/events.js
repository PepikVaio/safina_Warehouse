// Obsluha událostí aplikace
// =========================================================

// UDÁLOSTI
// =========================================================

function bind() {
  let suppressMobileNavClickUntil=0;
  const brandMark=$("brandMark");
  if(brandMark) {
    brandMark.addEventListener("click",()=>window.location.reload());
    brandMark.addEventListener("keydown",e=>{
      if(e.key==="Enter"||e.key===" ") {
        e.preventDefault();
        window.location.reload();
      }
    });
  }

  const on=(id,event,fn)=>{
    const el=$(id);
    if(el) el.addEventListener(event,fn);
  };

  const selectStockRow=(row,focus=true)=>{
    if(!row) return;
    selectedPartId=row.dataset.id;
    document.querySelectorAll("#partsTable tr.selected")
      .forEach(selectedRow=>selectedRow.classList.remove("selected"));
    row.classList.add("selected");
    if(focus) {
      row.focus({preventScroll:true});
      row.scrollIntoView({block:"nearest"});
    }
  };

  const handlePartRowClick=(e)=>{
    const row=e.target.closest("[data-id]");
    if(!row||!row.matches("#partsTable [data-id], #partsList [data-id], #wishlistTable tr[data-id], #wishlistList [data-id]")) return;

    const id=row.dataset.id;
    const mobileDetailItem=isMobileDevice()&&row.closest("#partsList, #wishlistList");
    if(mobileDetailItem) {
      lastPartTap={id:null,at:0};
      selectedPartId=id;
      document.querySelectorAll("#partsList .selected,#wishlistList .selected")
        .forEach(selectedRow=>selectedRow.classList.remove("selected"));
      row.classList.add("selected");
      showDetail(id);
      return;
    }

    const now=Date.now();
    selectedPartId=id;

    if(lastPartTap.id===id&&now-lastPartTap.at<850) {
      lastPartTap={id:null,at:0};
      showDetail(id);
    } else {
      lastPartTap={id,at:now};
      if(row.closest("#partsTable")) {
        selectStockRow(row);
      } else {
        document.querySelectorAll("#partsTable tr.selected,#partsList .stock-row.selected,#wishlistTable tr.selected,#wishlistList .selected")
        .forEach(selectedRow=>selectedRow.classList.remove("selected"));
        row.classList.add("selected");
      }
    }
  };

  on("partsTable","keydown",e=>{
    const current=e.target.closest("tr[data-id]");
    if(!current) return;

    if(e.key==="ArrowDown"||e.key==="ArrowUp") {
      e.preventDefault();
      const rows=[...$("partsTable").querySelectorAll("tr[data-id]")];
      const index=rows.indexOf(current);
      const next=rows[index+(e.key==="ArrowDown"?1:-1)];
      if(next) selectStockRow(next);
    } else if(e.key==="Enter") {
      e.preventDefault();
      selectedPartId=current.dataset.id;
      showDetail(selectedPartId);
    }
  });

  const handleMobileListKeydown=e=>{
    if((e.key==="Enter"||e.key===" ")&&e.target.closest(".stock-row")) {
      e.preventDefault();
      handlePartRowClick(e);
    }
    if(e.key==="Enter"&&e.target.closest(".wishlist-row")) {
      e.preventDefault();
      handlePartRowClick(e);
    }
  };

  on("partsList","keydown",handleMobileListKeydown);
  on("wishlistList","keydown",handleMobileListKeydown);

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
    notificationBatchActive=false;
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
  on("saveUsersList","click",saveUsersDraft);
  on("listUsersDialog","close",()=> {
    usersDraft=null;
  });

  // Přidání uživatele
  on("userForm","submit",saveUser);
  on("closeAddUser","click",()=>$("addUserDialog")?.close());
  on("closeAddUser2","click",()=>$("addUserDialog")?.close());
  on("githubTokenLink","click",copyNewUserTokenName);

  on("copyInvite","click",shareInviteLink);
  on("copyInviteOnly","click",copyInviteLink);
  on("saveInvite","click",saveInvite);

  // Karty náhradních dílů
  on("newPartBtn","click",()=>{
    if(requireWriter()) openPart();
  });

  on("closeDialog","click",()=>$("partDialog")?.close());
  on("cancelPart","click",()=>$("partDialog")?.close());
  on("partForm","submit",savePart);
  on("partDialog","close",reopenNotificationsAfterPartEdit);

  on("addSupplier","click",()=>addSupplierRow());
  on("partImage","change",previewImage);

  // Vyhledávání, filtry a QR skener
  on("searchInput","input",()=>{
    clearTimeout(stockSearchTimer);
    stockSearchTimer=setTimeout(render,300);
  });
  on("stockFilter","change",render);
  on("takePhotoBtn","click",openQrScanner);
  on("mobileTakePhotoBtn","click",event=>{
    if(event.detail>0&&Date.now()<suppressMobileNavClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    openQrScanner();
  });
  on("partsTable","click",handlePartRowClick);
  on("partsList","click",handlePartRowClick);
  on("wishlistTable","click",handlePartRowClick);
  on("wishlistList","click",handlePartRowClick);

  const mobileNav=document.querySelector(".mobile-bottom-nav .liquid-glass__content");
  let mobileNavHitTargets=[];
  let mobileNavBounds=null;
  const refreshMobileNavHitTargets=()=>{
    if(!mobileNav) return;
    mobileNavBounds=mobileNav.closest(".mobile-bottom-nav")?.getBoundingClientRect()||null;
    mobileNavHitTargets=[...mobileNav.querySelectorAll(".nav-btn")]
      .filter(button=>!button.classList.contains("hidden"))
      .map(button=>({button,rect:button.getBoundingClientRect()}));
  };
  if(mobileNav) {
    requestAnimationFrame(refreshMobileNavHitTargets);
    window.addEventListener("resize",refreshMobileNavHitTargets);
    window.visualViewport?.addEventListener("resize",refreshMobileNavHitTargets);
    const navVisibilityObserver=new MutationObserver(records=>{
      const visibilityChanged=records.some(record=>{
        const wasHidden=record.oldValue?.split(/\s+/).includes("hidden")||false;
        const isHidden=record.target.classList.contains("hidden");
        return wasHidden!==isHidden;
      });
      if(visibilityChanged) requestAnimationFrame(refreshMobileNavHitTargets);
    });
    navVisibilityObserver.observe(mobileNav,{subtree:true,attributes:true,attributeFilter:["class"],attributeOldValue:true});
  }

  document.querySelectorAll(".mobile-bottom-nav .nav-btn").forEach(button=>{
    if(button.dataset.view) button.addEventListener("click",event=>{
      if(event.detail>0&&Date.now()<suppressMobileNavClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      switchView(button.dataset.view);
    });
  });
  if(mobileNav) {
    const visibleTabs=()=>[...mobileNav.querySelectorAll(".nav-btn[data-view]")]
      .filter(button=>!button.classList.contains("hidden"));
    const activateGesture=(gesture,endX,endY)=>{
      const deltaX=endX-gesture.x;
      const deltaY=endY-gesture.y;
      suppressMobileNavClickUntil=Date.now()+700;

      if(Math.abs(deltaX)>32&&Math.abs(deltaX)>Math.abs(deltaY)*1.2) {
        const tabs=visibleTabs();
        const activeButton=gesture.button.dataset.view
          ? gesture.button
          : mobileNav.querySelector(".nav-btn.active[data-view]");
        const startIndex=tabs.indexOf(activeButton);
        const nextIndex=Math.max(0,Math.min(tabs.length-1,startIndex+(deltaX<0?1:-1)));
        if(startIndex>=0&&nextIndex!==startIndex) switchView(tabs[nextIndex].dataset.view);
      } else if(gesture.button.dataset.view) {
        switchView(gesture.button.dataset.view);
      } else if(gesture.button.id==="mobileTakePhotoBtn") {
        openQrScanner();
      }
    };
    let gesture=null;
    document.addEventListener("touchstart",event=>{
      if(!isMobileDevice()) return;
      const touch=event.changedTouches[0];
      if(!touch) return;
      const eventElement=event.target instanceof Element?event.target:null;
      const actualButton=eventElement?.closest(".mobile-bottom-nav .nav-btn");
      let hit=actualButton&&!actualButton.classList.contains("hidden")
        ? {button:actualButton}
        : mobileNavHitTargets.find(({rect})=>
            touch.clientX>=rect.left&&touch.clientX<=rect.right&&
            touch.clientY>=rect.top&&touch.clientY<=rect.bottom
          );
      if(!hit&&mobileNavBounds&&touch.clientX>=mobileNavBounds.left&&touch.clientX<=mobileNavBounds.right&&touch.clientY>=mobileNavBounds.top&&touch.clientY<=mobileNavBounds.bottom) {
        hit=mobileNavHitTargets.reduce((nearest,item)=>{
          const distance=Math.abs(touch.clientX-(item.rect.left+item.rect.width/2));
          return !nearest||distance<nearest.distance?{button:item.button,distance}:nearest;
        },null);
      }
      if(!hit) return;
      event.preventDefault();
      gesture={button:hit.button,x:touch.clientX,y:touch.clientY};
    },{capture:true,passive:false});
    document.addEventListener("touchmove",event=>{
      if(gesture) event.preventDefault();
    },{capture:true,passive:false});
    document.addEventListener("touchend",event=>{
      if(!gesture) return;
      event.preventDefault();
      const touch=event.changedTouches[0];
      const current=gesture;
      gesture=null;
      if(touch) activateGesture(current,touch.clientX,touch.clientY);
    },{capture:true,passive:false});
    document.addEventListener("touchcancel",()=>{gesture=null;},{capture:true,passive:true});
  }
  moveMobileNavIndicator("stock");

  // Příjem a výdej
  on("closeReceiptDialog","click",()=>movementElement("dialog","in").close());
  on("closeIssueDialog","click",()=>movementElement("dialog","out").close());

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
      part.addEventListener("change",()=>updateMovementLocations(mode));
    }

    if(location) {
      location.addEventListener("change",()=>{
        const fields=movementElement("newLocationFields",mode);

        if(fields) {
          fields.classList.toggle("hidden",location.value!=="new");
        }
      });
    }
  });

  // Detail dílu
  on("closeDetail","click",closeDetailDialog);
  on("detailClose2","click",closeDetailDialog);
  on("detailDialog","close",reopenNotificationsAfterDetail);

  on("detailEdit","click",()=>{
    if(!requireWriter()) return;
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
  on("detailWishlist","click",addToWishlist);

  // Tisk QR štítku
on("detailPrint","click",()=>showPrint(currentDetailId));

on("closePrint","click",closePrintDialog);
on("closePrint2","click",closePrintDialog);

on("printBtn","click",printLabel);


  // Historie
  on("historySearch","input",renderHistory);
  on("historyFilter","change",renderHistory);
}

