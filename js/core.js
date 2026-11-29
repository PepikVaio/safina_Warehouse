
const PROFILE_KEY = "sklad-profile-v1";
const REPO_OWNER = "PepikVaio";
const REPO_NAME = "safina_Warehouse_Data";
const $ = id => document.getElementById(id);

const isMobileDevice = () => {
  const userAgent=navigator.userAgent||"";
  return Boolean(
    navigator.userAgentData?.mobile||
    /iPhone|iPad|iPod|Android|Mobile/i.test(userAgent)||
    (/Macintosh/i.test(userAgent)&&navigator.maxTouchPoints>1)
  );
};

document.documentElement.classList.toggle("mobile-device",isMobileDevice());

let parts = [], historyItems = [], wishlistItems = [], selectedPartId = null, movementMode = "in", currentDetailId = null;
let wishlistDeletedPartIds = new Set();
let fileState = { data: null, history: null, wishlist: null, movementRequests: null, pushSubscriptions: null };
let movementRequests = [];
let movementRequestsRevision = 0;
let pushSubscriptionItems = [];
let movementRequestApprovalPending = new Set();
let notificationBatchIds = new Set();
let notificationBatchActive = false;
let returnToNotificationsAfterDetail = false;
let returnToNotificationsAfterPartEdit = false;
let selectedNotificationMovementRequestId = null;
let notificationRequestToApproveOnPartSave = null;
let currentRole = "read";
let currentUser = null;
let currentUserTokenHash = null;
let pushNotificationsEnabled = false;
let usersData = { users: [] }, usersFileSha = null, pendingInvite = null;
let usersDraft = null;
let currentImageData = null;
let lastPartTap = { id: null, at: 0 };
let currentLastLogin = null;
let currentAccessStatus = "";
let accountResolved = false;
let stockLoadMessage = "";
let stockSearchTimer = null;
let notificationPollTimer = null;

let qrScannerStream = null;
let qrScannerFrame = null;
let qrScannerLibrary = null;

const total = p => (p.locations || []).reduce((n,l)=>n + (Number(l.qty)||0),0);
const formatLocation = location => {
  const rack=String(location?.rack||"").trim();
  const box=String(location?.box||"").trim();
  return `${rack}${box}`;
};
const formatLocationText = value => String(value||"").trim().replace(/\s*\/\s*/g,"");
const isUserActive = u => u?.status !== "deactive";

const today = () => {
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
};

const dateText = d => d ? new Date(`${d}T00:00:00`).toLocaleDateString("cs-CZ") : "—";
const dateTimeText = d => d ? new Date(d).toLocaleString("cs-CZ") : "—";
const wishlistDateKey = value => {
  const date=new Date(value);
  if(Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
};
const wishlistEventKey = item => {
  const day=wishlistDateKey(item.at);
  return item.partId&&item.user&&day
    ? JSON.stringify([item.partId,item.user,day])
    : JSON.stringify([item.id,item.partId,item.user,item.at]);
};

const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({
  "&":"&amp;",
  "<":"&lt;",
  ">":"&gt;",
  '"':"&quot;",
  "'":"&#39;"
}[c]));

const profile = () => {
  try {
    return JSON.parse(localStorage.getItem(PROFILE_KEY)||"{}");
  } catch {
    return {};
  }
};

const isConfigured = p => !!p.token;

const hasActiveAccess = () =>
  !!currentUser &&
  currentAccessStatus !== "deactive" &&
  currentAccessStatus !== "removed";

const isSupervisor = () => hasActiveAccess() && currentRole === "supervisor";

const canRequestMovement = () => hasActiveAccess() && (isWriter() || isSupervisor());

const canReviewMovementRequests = () => isWriter();

const isReader = () => hasActiveAccess() && currentRole === "read";

const isWriter = () =>
  hasActiveAccess() &&
  (currentRole === "write" || currentRole === "admin");

const isAdmin = () =>
  hasActiveAccess() &&
  currentRole === "admin";

const roleLabel = role => ({
  read:"Read – pouze prohlížení",
  write:"Write – úpravy skladu",
  supervisor:"Supervisor – pohyby ke schválení",
  admin:"Admin – správce"
})[role] || role;


// STAV UKLÁDACÍCH TLAČÍTEK
// =========================================================

async function withButtonLoading(button, loadingText, action, textTarget=button) {
  if(!button) return await action();

  const target=textTarget||button;
  const originalText=target.textContent;
  const wasDisabled=button.disabled;

  button.disabled=true;
  target.textContent=loadingText;

  try {
    return await action();
  } finally {
    button.disabled=wasDisabled;
    target.textContent=originalText;
  }
}

// Keep focus inside native dialogs without highlighting a close/cancel button
// or the heading. Forms can pass their preferred field explicitly.
function openDialog(dialog, focusTarget=null) {
  if(!dialog) return;
  dialog.showModal();
  requestAnimationFrame(()=>{
    if(!dialog.open) return;
    const firstTextField=dialog.querySelector(
      'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([disabled]):not([readonly]),textarea:not([disabled])'
    );
    const target=focusTarget||(
      firstTextField&&!firstTextField.closest(".hidden")?firstTextField:dialog
    );
    if(target===dialog) dialog.tabIndex=-1;
    target.focus({preventScroll:true});
  });
}

function setSaveButtonState(button,hasChanges) {
  if(!button) return;
  button.dataset.noChanges=hasChanges?"false":"true";
}

function watchSaveButton(button,form,getSnapshot) {
  if(!button||!form||typeof getSnapshot!=="function") return;
  if(!button._saveWatcher) {
    button._saveWatcher={form,getSnapshot,baseline:""};
    const update=()=>{
      const watcher=button._saveWatcher;
      setSaveButtonState(button,JSON.stringify(watcher.getSnapshot())!==watcher.baseline);
    };
    button._saveUpdate=update;
    form.addEventListener("input",update);
    form.addEventListener("change",update);
    if(button.type==="submit") {
      button.addEventListener("click",event=>{
        if(button.dataset.noChanges!=="true") return;
        event.preventDefault();
        event.stopImmediatePropagation();
        toast("Není co uložit.");
      });
    }
  }
  button._saveWatcher.form=form;
  button._saveWatcher.getSnapshot=getSnapshot;
  button._saveWatcher.baseline=JSON.stringify(getSnapshot());
  setSaveButtonState(button,false);
}

function updateWatchedSaveButton(button) {
  button?._saveUpdate?.();
}

function stopIfNothingToSave(button,event) {
  if(button?.dataset.noChanges!=="true") return false;
  event?.preventDefault();
  toast("Není co uložit.");
  return true;
}

// UDÁLOSTI
// =========================================================

function bind() {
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
  on("partsTable","click",handlePartRowClick);
  on("partsList","click",handlePartRowClick);
  on("wishlistTable","click",handlePartRowClick);
  on("wishlistList","click",handlePartRowClick);

  document.querySelectorAll(".nav-btn").forEach(b=>{
    b.addEventListener("click",()=>switchView(b.dataset.view));
  });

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


// STAV A UŽIVATEL
// =========================================================

function setState(s) {
  const el=$("saveState");
  if(el) el.textContent=s;
}

function updateIdentity() {
  const el=$("userIdentity");
  if(!el) return;

  const checking=!!profile().token&&!accountResolved;
  el.textContent=currentUser
    ? `${currentUser.firstName} ${currentUser.lastName}`
    : currentAccessStatus==="removed"
      ? "Přístup odebrán"
      : currentAccessStatus==="error"
        ? "Ověření selhalo"
        : checking
          ? "Ověřuji účet…"
          : "Přihlásit";

  const settingsButton=$("settingsBtn");
  if(settingsButton) settingsButton.disabled=checking;

  updateUserSettings();
}

function updateUserSettings() {
  const configured=!!currentUser;

  const profileInfo=$("userProfileInfo");
  if(profileInfo) profileInfo.classList.toggle("hidden",!configured);

  const loginFields=$("loginFields");
  if(loginFields) loginFields.classList.toggle("hidden",configured);

  const saveButton=$("saveSettingsButton");
  if(saveButton) saveButton.classList.toggle("hidden",configured);

  const nameField=$("settingsUserName");
  if(nameField) {
    nameField.textContent=configured
      ? `${currentUser.lastName} ${currentUser.firstName}`
      : "Přihlásit";
  }

  const accountType=$("settingsAccountType");
  if(accountType) {
    accountType.textContent=configured
      ? (currentRole==="admin" ? "Administrátor" : "Uživatel skladu")
      : "";
  }

  const firstName=$("settingsFirstName");
  if(firstName) {
    firstName.textContent=configured
      ? currentUser.firstName
      : "Přihlásit";
  }

  const lastName=$("settingsLastName");
  if(lastName) {
    lastName.textContent=configured
      ? currentUser.lastName
      : "";
  }

  const role=$("settingsRole");
  if(role) {
    role.textContent=
      currentAccessStatus==="deactive"
        ? "Deaktivováno"
        : currentAccessStatus==="removed"
          ? "Přístup odebrán"
          : roleLabel(currentRole);
  }

  const loginField=$("settingsLastLogin");
  if(loginField) {
    loginField.textContent=currentLastLogin
      ? dateTimeText(currentLastLogin)
      : "—";
  }

  const operationField=$("settingsOperationCount");
  if(operationField) {
    const userName=currentUser
      ? `${currentUser.firstName} ${currentUser.lastName}`
      : "";

    const count=historyItems.filter(h=>h.user===userName).length;

    operationField.textContent=
      !configured || currentAccessStatus==="deactive"
        ? "—"
        : String(count);
  }

  const versionField=$("appVersion");
  if(versionField) {
    versionField.textContent="—";
  }

  const logoutButton=$("logoutBtn");
  if(logoutButton) {
    logoutButton.classList.toggle("hidden",!configured);
  }

}

function toast(s,duration=2800) {
  const t=$("toast");

  if(!t) {
    console.warn(s);
    return;
  }

  const dialog=document.querySelector("dialog[open]");

  if(dialog) {
    dialog.append(t);
  } else {
    document.body.append(t);
  }

  t.textContent=s;
  t.classList.add("show");

  clearTimeout(t.toastTimer);

  if(duration<=0) {
    t.toastTimer=null;
    return;
  }

  t.toastTimer=setTimeout(()=>{
    t.classList.remove("show");
    document.body.append(t);
  },duration);
}

function hideToast() {
  const t=$("toast");
  if(!t) return;
  clearTimeout(t.toastTimer);
  t.classList.remove("show");
  document.body.append(t);
}

function requireWriter() {
  if(!currentUser) {
    openSettings();
    toast("Nejdříve se přihlas do skladu.");
    return false;
  }

  if(!hasActiveAccess()) {
    openSettings();
    toast("Tvůj účet je deaktivován.");
    return false;
  }

  if(!isWriter()) {
    toast("Tento přístupový klíč umožňuje pouze prohlížení.");
    return false;
  }

  return true;
}

function requireMovementAccess() {
  if(!currentUser) {
    openSettings();
    toast("Nejdříve se přihlas do skladu.");
    return false;
  }
  if(!hasActiveAccess()) {
    openSettings();
    toast("Tvůj účet je deaktivován.");
    return false;
  }
  if(!canRequestMovement()) {
    toast("Tento účet nemá oprávnění k příjmu ani výdeji.");
    return false;
  }
  return true;
}


