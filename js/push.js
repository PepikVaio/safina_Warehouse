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
  const registration=await navigator.serviceWorker.getRegistration();
  const subscription=await registration?.pushManager.getSubscription();
  if(!subscription) return false;

  return pushSubscriptionItems.some(item=>
    item.tokenHash===currentUserTokenHash&&item.endpoint===subscription.endpoint
  );
}

function pushEndpointStorageKey() {
  return `safina-push-endpoint-${currentUserTokenHash}`;
}

function applyPushNotificationButtonState(enabled) {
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
  pushNotificationsEnabled=enabled;
  updateNotificationBadge();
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
  if(!supportsPushNotifications()) {
    toast("Tento prohlížeč nebo připojení push oznámení nepodporuje.");
    return;
  }
  if(isIosDevice()&&!isInstalledWebApp()) {
    toast("Na iPhonu nejdřív přidej aplikaci na plochu a otevři ji odtud.");
    return;
  }

  const enabled=button.dataset.enabled==="true";
  const label=$("pushNotificationLabel");
  await withButtonLoading(
    button,
    enabled?"Vypínám…":"Zapínám…",
    async()=>{
    let enabled=button.dataset.enabled==="true";
    let permission=Notification.permission;

    // Permission must be requested directly from this button click.
    if(permission==="default") permission=await Notification.requestPermission();
    if(permission!=="granted") {
      if(permission==="denied") toast("Povol oznámení v nastavení zařízení a zkus to znovu.");
      return;
    }

    if(button.dataset.enabled!=="true") {
      try {
        enabled=await isPushNotificationsEnabled();
      } catch {}
    }

    if(enabled) {
      const registration=await navigator.serviceWorker.getRegistration();
      const subscription=await registration?.pushManager.getSubscription();
      if(subscription) {
        await savePushSubscriptionRecord(subscription.toJSON(),true);
        await subscription.unsubscribe();
      }
      localStorage.removeItem(pushEndpointStorageKey());
      pushNotificationsEnabled=false;
      updateNotificationBadge();
      toast("Oznámení jsou vypnutá.");
    } else {
      const registration=await navigator.serviceWorker.register("./service-worker.js",{scope:"./"});
      let subscription=await registration.pushManager.getSubscription();
      if(!subscription) {
        subscription=await registration.pushManager.subscribe({
          userVisibleOnly:true,
          applicationServerKey:base64UrlToBytes(SAFINA_VAPID_PUBLIC_KEY)
        });
      }
      await savePushSubscriptionRecord(subscription.toJSON());
      localStorage.setItem(pushEndpointStorageKey(),subscription.endpoint);
      pushNotificationsEnabled=true;
      updateNotificationBadge();
      toast("Oznámení jsou zapnutá.");
    }
    },
    label
  ).catch(error=>{
    toast(`Nastavení oznámení se nepodařilo uložit. ${error.message}`);
  });
  await updatePushNotificationButton();
}
