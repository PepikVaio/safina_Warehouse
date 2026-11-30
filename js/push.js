const SAFINA_VAPID_PUBLIC_KEY="BP6gDZh8ucIVRd8GSCAvGAd7AO94Ct6AcGLYgsZaurWCPquaW_7uceD3qi8B5t2HEuZ-uFFKJiEUcVFV0p-bLyE";
function supportsPushNotifications() {
  return !!(
    window.isSecureContext&&
    "serviceWorker" in navigator&&
    "PushManager" in window&&
    "Notification" in window
  );
}

function isIosDevice() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)||
    (navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);
}

function isInstalledWebApp() {
  return window.matchMedia?.("(display-mode: standalone)").matches||
    window.navigator.standalone===true;
}

function base64UrlToBytes(value) {
  const padded=value+"=".repeat((4-value.length%4)%4);
  const binary=atob(padded.replace(/-/g,"+").replace(/_/g,"/"));
  return Uint8Array.from(binary,char=>char.charCodeAt(0));
}

async function isPushNotificationsEnabled() {
  if(!supportsPushNotifications()||Notification.permission!=="granted"||!currentUserTokenHash) return false;
  const registration="serviceWorker" in navigator
    ?await navigator.serviceWorker.getRegistration()
    :null;
  const subscription=await registration?.pushManager.getSubscription();
  if(!subscription) return false;

  return pushSubscriptionItems.some(item=>
    item.tokenHash===currentUserTokenHash&&item.endpoint===subscription.endpoint
  );
}

function pushEndpointStorageKey() {
  return `safina-push-endpoint-${currentUserTokenHash}`;
}

function renderPushNotificationButton(enabled) {
  const button=$("pushNotificationToggle");
  const icon=$("pushNotificationIcon");
  const label=$("pushNotificationLabel");
  if(!button||!icon||!label) return;

  button.dataset.enabled=String(enabled);
  button.classList.toggle("push-enabled",enabled);
  button.setAttribute("aria-pressed",String(enabled));
  label.textContent=enabled?"Vypnout":"Zapnout";
  icon.src=enabled?"assets/icons/bell-ring.svg":"assets/icons/bell.svg";
  button.setAttribute("aria-label",enabled?"Vypnout oznámení":"Zapnout oznámení");
}

function applyPushNotificationButtonState(enabled) {
  pushNotificationsEnabled=enabled;
  if($("notificationsDialog")?.open&&!pushNotificationDraftTouched) {
    pushNotificationsDraft=enabled;
  }
  renderPushNotificationButton(pushNotificationsDraft??enabled);
  updateNotificationBadge();
  updateNotificationsSaveButtonState();
}

function beginPushNotificationDraft() {
  pushNotificationsDraft=pushNotificationsEnabled;
  pushNotificationDraftTouched=false;
  pendingPushSubscription=null;
  pendingPushSubscriptionCreated=false;
  renderPushNotificationButton(pushNotificationsDraft);
  updateNotificationsSaveButtonState();
}

function discardPushNotificationDraft() {
  const subscription=pendingPushSubscription;
  const shouldUnsubscribe=pendingPushSubscriptionCreated;
  pendingPushSubscription=null;
  pendingPushSubscriptionCreated=false;
  pushNotificationsDraft=null;
  pushNotificationDraftTouched=false;
  renderPushNotificationButton(pushNotificationsEnabled);
  updateNotificationsSaveButtonState();
  if(shouldUnsubscribe&&subscription) {
    void subscription.unsubscribe().catch(()=>{});
  }
}

async function savePushNotificationDraft() {
  if(pushNotificationsDraft===null) return false;

  const enabled=pushNotificationsDraft;
  if(enabled===pushNotificationsEnabled) {
    if(pendingPushSubscriptionCreated&&pendingPushSubscription) {
      await pendingPushSubscription.unsubscribe();
    }
    pendingPushSubscription=null;
    pendingPushSubscriptionCreated=false;
    pushNotificationsDraft=null;
    pushNotificationDraftTouched=false;
    renderPushNotificationButton(pushNotificationsEnabled);
    updateNotificationsSaveButtonState();
    return false;
  }

  const registration="serviceWorker" in navigator
    ?await navigator.serviceWorker.getRegistration()
    :null;
  const subscription=pendingPushSubscription||await registration?.pushManager.getSubscription();

  if(enabled) {
    if(!subscription) throw new Error("Před uložením zapni oznámení v tomto dialogu.");
    await savePushSubscriptionRecord(subscription.toJSON());
    localStorage.setItem(pushEndpointStorageKey(),subscription.endpoint);
  } else {
    const savedSubscription=subscription?.toJSON()||pushSubscriptionItems.find(item=>item.tokenHash===currentUserTokenHash);
    if(savedSubscription) await savePushSubscriptionRecord(savedSubscription,true);
    if(subscription) await subscription.unsubscribe();
    localStorage.removeItem(pushEndpointStorageKey());
  }

  pushNotificationsEnabled=enabled;
  pendingPushSubscription=null;
  pendingPushSubscriptionCreated=false;
  pushNotificationsDraft=null;
  pushNotificationDraftTouched=false;
  renderPushNotificationButton(enabled);
  updateNotificationBadge();
  updateNotificationsSaveButtonState();
  return true;
}

async function updatePushNotificationButton() {
  const button=$("pushNotificationToggle");
  if(!button) return;

  const available=!!currentUser&&canReviewMovementRequests();
  if(!available) {
    button.classList.add("hidden");
    pushNotificationsEnabled=false;
    updateNotificationBadge();
    return;
  }

  button.classList.remove("hidden");
  const localEndpoint=localStorage.getItem(pushEndpointStorageKey());
  const localEnabled=!!localEndpoint&&window.Notification?.permission==="granted";
  applyPushNotificationButtonState(localEnabled);

  try {
    const enabled=await isPushNotificationsEnabled();
    applyPushNotificationButtonState(enabled);
    if(enabled) {
      const registration=await navigator.serviceWorker.getRegistration();
      const subscription=await registration?.pushManager.getSubscription();
      if(subscription) localStorage.setItem(pushEndpointStorageKey(),subscription.endpoint);
    } else {
      localStorage.removeItem(pushEndpointStorageKey());
    }
  } catch(error) {
    console.warn("Stav push oznámení se nepodařilo načíst.",error);
  }
}

async function maybeShowPushSetupDialog() {
  if(!currentUser||!canReviewMovementRequests()) return;
  const shownKey=`safina-push-intro-${currentUserTokenHash}`;
  if(localStorage.getItem(shownKey)) return;

  try {
    await updatePushNotificationButton();
    if(pushNotificationsEnabled) {
      localStorage.setItem(shownKey,"shown");
      return;
    }
    const hint=isIosDevice()&&!isInstalledWebApp()
      ?"Na iPhonu nejdřív přidej aplikaci na plochu. Potom v Notifikacích klepni vlevo na Zapnout."
      :!supportsPushNotifications()
        ?"Tento prohlížeč nebo připojení nepodporuje push oznámení."
        :"Chceš dostávat upozornění i po zavření aplikace? Klepni vlevo na Zapnout a povol je v systému.";
    const opening=openNotifications();
    toast(hint);
    if(!await opening) return;
    localStorage.setItem(shownKey,"shown");
  } catch(error) {
    console.warn("Úvodní informace o push oznámeních se nepodařila zobrazit.",error);
  }
}

async function togglePushNotifications() {
  const button=$("pushNotificationToggle");
  if(!button||button.disabled) return;
  if(!currentUser||!canReviewMovementRequests()) {
    toast("Notifikace jsou dostupné pouze správci a uživateli Write.");
    return;
  }
  const enabled=pushNotificationsDraft??pushNotificationsEnabled;
  const nextEnabled=!enabled;
  const label=$("pushNotificationLabel");
  const wasDisabled=button.disabled;

  try {
    if(nextEnabled) {
      if(!supportsPushNotifications()) {
        toast("Tento prohlížeč nebo připojení push oznámení nepodporuje.");
        return;
      }
      if(isIosDevice()&&!isInstalledWebApp()) {
        toast("Na iPhonu nejdřív přidej aplikaci na plochu a otevři ji odtud.");
        return;
      }

      button.disabled=true;
      label.textContent="Zapínám…";
      let permission=Notification.permission;
      if(permission==="default") permission=await Notification.requestPermission();
      if(permission!=="granted") {
        if(permission==="denied") toast("Povol oznámení v nastavení zařízení a zkus to znovu.");
        return;
      }

      const registration=await navigator.serviceWorker.register("./service-worker.js",{scope:"./"});
      let subscription=await registration.pushManager.getSubscription();
      if(!subscription) {
        subscription=await registration.pushManager.subscribe({
          userVisibleOnly:true,
          applicationServerKey:base64UrlToBytes(SAFINA_VAPID_PUBLIC_KEY)
        });
        pendingPushSubscriptionCreated=true;
      }
      pendingPushSubscription=subscription;
    }

    if(!nextEnabled&&pendingPushSubscriptionCreated&&pendingPushSubscription) {
      await pendingPushSubscription.unsubscribe();
      pendingPushSubscription=null;
      pendingPushSubscriptionCreated=false;
    }

    pushNotificationsDraft=nextEnabled;
    pushNotificationDraftTouched=true;
    renderPushNotificationButton(nextEnabled);
    updateNotificationsSaveButtonState();
    toast("Změna se uloží tlačítkem Uložit.");
  } catch(error) {
    toast(`Nastavení oznámení se nepodařilo připravit. ${error.message}`);
  } finally {
    button.disabled=wasDisabled;
    renderPushNotificationButton(pushNotificationsDraft??pushNotificationsEnabled);
  }
}
