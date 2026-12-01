
const PROFILE_KEY = "sklad-profile-v1";
const REPO_OWNER = "PepikVaio";
const REPO_NAME = "safina_Warehouse_Data";
const $ = id => document.getElementById(id);

const isMobileDevice = () => window.safinaIsMobileDevice();

document.documentElement.classList.toggle("mobile-device",isMobileDevice());

let parts = [], historyItems = [], wishlistItems = [], selectedPartId = null, selectedHistoryKey = null, movementMode = "in", currentDetailId = null;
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
let pushNotificationsDraft = null;
let pushNotificationDraftTouched = false;
let pendingPushSubscription = null;
let pendingPushSubscriptionCreated = false;
let usersData = { users: [] }, usersFileSha = null, pendingInvite = null, pendingInviteError = "";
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
const partUnit = p => String(p?.unit||p?.locations?.find(location=>location.unit)?.unit||"ks");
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

const roleLabel = role => ({
  read:"Read – pouze prohlížení",
  write:"Write – úpravy skladu",
  supervisor:"Supervisor – pohyby ke schválení",
  admin:"Admin – správce"
})[role] || role;

const ROLE_HIERARCHY=Object.freeze(["admin","write","supervisor","read"]);

function hasRoleAtLeast(requiredRole) {
  if(!hasActiveAccess()) return false;
  const userRank=ROLE_HIERARCHY.indexOf(currentRole);
  const requiredRank=ROLE_HIERARCHY.indexOf(requiredRole);
  return userRank!==-1&&requiredRank!==-1&&userRank<=requiredRank;
}

function hasPermission(permission) {
  if(!hasActiveAccess()) return false;
  switch(permission) {
    case "manageUsers": return currentRole==="admin";
    case "editParts":
    case "writeStock":
    case "reviewMovements":
    case "managePushNotifications": return hasRoleAtLeast("write");
    case "canMoveStock":
    case "viewStockQuantities":
    case "viewStockLocations":
    case "viewWishlistDetails":
    case "viewHistory":
    case "viewOrders": return hasRoleAtLeast("supervisor");
    case "viewStock":
    case "viewWishlist":
    case "addWishlist":
    case "scanQr": return true;
    default: return false;
  }
}

const canReviewMovementRequests=()=>hasPermission("reviewMovements");
const isAdmin=()=>hasPermission("manageUsers");


function currentMovementWorkflow() {
  if(!hasActiveAccess()) return "none";
  if(currentRole==="supervisor") return "approval";
  return currentRole==="admin"||currentRole==="write"?"direct":"none";
}

const isSupervisor=()=>currentMovementWorkflow()==="approval";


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

// Obsluha událostí je v events.js.


// STAV A UŽIVATEL
// =========================================================

function setState(s) {
  const el=$("saveState");
  if(el) el.textContent=s;
}

function updateIdentity() {
  const el=$("userIdentity");
  if(!el) return;

  $("userIdentityIcon")?.classList.toggle("hidden",!currentUser);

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

function requirePermission(permission) {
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

  return hasPermission(permission);
}

function requireWriter() {
  return requirePermission("writeStock");
}

function requireMovementAccess() {
  return requirePermission("canMoveStock");
}


