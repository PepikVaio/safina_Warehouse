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

function currentPushElements() {
  return {
    status:$("pushNotificationStatus"),
    enable:$("enablePushNotifications"),
    disable:$("disablePushNotifications")
  };
}

async function updatePushControls() {
  const {status,enable,disable}=currentPushElements();
  if(!status||!enable||!disable) return;

  const allowed=!!currentUser&&canReviewMovementRequests();
  enable.classList.toggle("hidden",!allowed);
  disable.classList.add("hidden");
  if(!allowed) {
    status.textContent="Push oznámení jsou dostupná pouze pro aktivní Admin a Write.";
    return;
  }
  if(!supportsPushNotifications()) {
    status.textContent="Tento prohlížeč push oznámení nepodporuje. Otevři aplikaci přes HTTPS v podporovaném prohlížeči.";
    enable.classList.add("hidden");
    return;
  }

  if(Notification.permission==="denied") {
    status.textContent="Oznámení jsou v nastavení zařízení zablokovaná. Povol je tam a potom se vrať sem.";
    enable.classList.add("hidden");
    return;
  }

  if(isIosDevice()&&!isInstalledWebApp()) {
    status.textContent="Na iPhonu nejdřív přidej aplikaci na plochu a otevři ji odtud.";
    enable.classList.add("hidden");
    return;
  }

  try {
    const registration=await navigator.serviceWorker.getRegistration();
    const subscription=await registration?.pushManager.getSubscription();
    if(subscription) {
      status.textContent="Oznámení jsou na tomto zařízení zapnutá.";
      enable.classList.add("hidden");
      disable.classList.remove("hidden");
      return;
    }
  } catch {}

  status.textContent=Notification.permission==="granted"
    ?"Pro toto zařízení ještě nejsou oznámení zapnutá."
    :"Zapni oznámení, aby ti při zavřené aplikaci přišlo upozornění na schválení.";
  enable.classList.remove("hidden");
}

async function enablePushNotifications() {
  const {status,enable}=currentPushElements();
  if(!currentUser||!canReviewMovementRequests()) {
    toast("Push oznámení jsou dostupná pouze pro aktivní Admin a Write.");
    return;
  }
  if(isIosDevice()&&!isInstalledWebApp()) {
    toast("Na iPhonu nejdřív otevři nabídku Sdílet v Safari, zvol Přidat na plochu a spusť aplikaci z nové ikony.");
    return;
  }
  if(!supportsPushNotifications()) {
    toast("Tento prohlížeč nebo připojení push oznámení nepodporuje.");
    return;
  }

  try {
    if(status) status.textContent="Žádám o povolení oznámení…";
    const permission=await Notification.requestPermission();
    if(permission!=="granted") {
      if(status) status.textContent=permission==="denied"
        ?"Oznámení byla zamítnuta. Povol je v nastavení zařízení.":"Oznámení nebyla povolena.";
      return;
    }

    if(status) status.textContent="Registruji zařízení…";
    const registration=await navigator.serviceWorker.register("./service-worker.js",{scope:"./"});
    let subscription=await registration.pushManager.getSubscription();
    if(!subscription) {
      subscription=await registration.pushManager.subscribe({
        userVisibleOnly:true,
        applicationServerKey:base64UrlToBytes(SAFINA_VAPID_PUBLIC_KEY)
      });
    }

    await savePushSubscriptionRecord(subscription.toJSON());
    toast("Oznámení jsou pro toto zařízení zapnutá.");
  } catch(error) {
    if(status) status.textContent=`Oznámení se nepodařilo zapnout: ${error.message}`;
    toast(`Oznámení se nepodařilo zapnout. ${error.message}`);
  } finally {
    await updatePushControls();
  }
}

async function disablePushNotifications() {
  const {status}=currentPushElements();
  if(!currentUser||!canReviewMovementRequests()) return;

  try {
    const registration=await navigator.serviceWorker.getRegistration();
    const subscription=await registration?.pushManager.getSubscription();
    if(subscription) {
      await savePushSubscriptionRecord(subscription.toJSON(),true);
      await subscription.unsubscribe();
    }
    toast("Oznámení byla pro toto zařízení vypnuta.");
  } catch(error) {
    if(status) status.textContent=`Oznámení se nepodařilo vypnout: ${error.message}`;
    toast(`Oznámení se nepodařilo vypnout. ${error.message}`);
  } finally {
    await updatePushControls();
  }
}
