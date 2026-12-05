// =========================================================
// START A INICIALIZACE
// =========================================================

async function init() {
  try {
    bind();
    readInviteFromUrl();
    updateIdentity();
    applyPermissions();

    const p=profile();
    fillSettings(p);

    if(pendingInvite||pendingInviteError) {
      setState(pendingInvite?"Čeká se na potvrzení pozvánky":"Pozvánku se nepodařilo načíst");

    } else if(isConfigured(p)) {
      try {
        const allowed=await loadAll();

        if(!allowed) {
          openSettings();
        } else if(new URLSearchParams(location.search).get("notifications")==="1") {
          const url=new URL(location.href);
          url.searchParams.delete("notifications");
          history.replaceState(null,"",url.pathname+url.search+url.hash);
          await openNotifications();
        } else {
          await maybeShowPushSetupDialog();
        }

      } catch(e) {
        setState("Chyba připojení");
        toast(e.message);
        openSettings();
      }

    } else {
      setState("Nastav připojení");
      openSettings();
    }

    render();
    if(hasActiveAccess()) switchView("stock");

    if(pendingInvite&&window.safinaIsStandalone?.()) {
      // Otevření pozvánky v nainstalované aplikaci dokončí přihlášení,
      // protože uživatel předtím výslovně zvolil přidání na plochu.
      await saveInvite();
    } else if(pendingInvite||pendingInviteError) {
      await showPendingInviteDialog();
    }

  } catch(e) {
    console.error("Chyba inicializace:",e);
    setState("Chyba inicializace");
    toast(`Aplikaci se nepodařilo spustit: ${e.message}`);
  }
}


// =========================================================
// SPUŠTĚNÍ APLIKACE
// =========================================================

init();
