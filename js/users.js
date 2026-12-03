// POZVÁNKY
// =========================================================

function base64UrlEncode(value) {
  const bytes=new TextEncoder().encode(value);
  let binary="";

  bytes.forEach(b=>binary+=String.fromCharCode(b));

  return btoa(binary)
    .replace(/\+/g,"-")
    .replace(/\//g,"_")
    .replace(/=+$/g,"");
}

function base64UrlDecode(value) {
  const raw=value.replace(/-/g,"+").replace(/_/g,"/");
  const binary=atob(raw+"=".repeat((4-raw.length%4)%4));

  return new TextDecoder().decode(
    Uint8Array.from(binary,c=>c.charCodeAt(0))
  );
}

function readInviteFromUrl() {
  const hasInviteHash=location.hash.startsWith("#invite");
  const raw=location.hash.startsWith("#invite=")
    ? location.hash.slice(8)
    : "";

  if(!hasInviteHash) return;

  try {
    if(!raw) throw new Error("Pozvánka nebyla nalezena. Otevři celý pozvánkový odkaz.");

    const data=JSON.parse(base64UrlDecode(raw));

    if(
      data&&
      typeof data.token==="string"&&
      data.token&&
      data.firstName&&
      data.lastName&&
      ["read","write","supervisor","admin"].includes(data.role)
    ) {
      const savedProfile=profile();
      if(savedProfile?.token===data.token) {
        pendingInvite=null;
      } else {
        pendingInvite=data;
      }
    } else {
      throw new Error("Pozvánka je neplatná nebo poškozená.");
    }
  } catch(e) {
    pendingInviteError=e.message||"Pozvánka je neplatná nebo poškozená.";
  }

  // Keep the invite URL in the browser until installation. The installed app
  // receives it through its invite-specific start URL and can then clear it.
  if(window.safinaIsStandalone?.()||!pendingInvite) {
    history.replaceState(null,"",location.pathname+location.search);
  }
}

async function verifyPendingInvite() {
  if(!pendingInvite?.inviteExpiresAt) {
    throw new Error("Pozvánka nemá nastavenou platnost. Požádej správce o novou.");
  }

  const expires=Date.parse(pendingInvite.inviteExpiresAt);

  if(!Number.isFinite(expires)||Date.now()>expires) {
    throw new Error("Platnost pozvánky vypršela. Požádej správce o novou.");
  }

  const file=await apiGet("users.json");

  if(!file?.content) {
    throw new Error("Nelze ověřit pozvánku v users.json.");
  }

  const data=JSON.parse(decodeContent(file.content));
  const hash=await sha256Token(pendingInvite.token);

  const match=(Array.isArray(data.users)?data.users:[]).find(
    u=>typeof u.tokenHash==="string"&&u.tokenHash.toLowerCase()===hash
  );

  if(!match) {
    throw new Error("Pozvánka již není platná nebo byl uživatel odebrán.");
  }

  if(!isUserActive(match)) {
    throw new Error("Tento účet je deaktivován.");
  }

  if(match.inviteUsedAt) {
    throw new Error("Tato pozvánka už byla použita. Požádej správce o novou.");
  }

  if(match.inviteExpiresAt!==pendingInvite.inviteExpiresAt) {
    throw new Error("Pozvánka neodpovídá záznamu v users.json.");
  }

  if(
    match.firstName!==pendingInvite.firstName||
    match.lastName!==pendingInvite.lastName||
    match.role!==pendingInvite.role
  ) {
    throw new Error("Údaje pozvánky neodpovídají záznamu uživatele.");
  }
}


async function consumePendingInvite() {
  const tokenHash=await sha256Token(pendingInvite.token);

  // Use GitHub's file SHA as a compare-and-swap guard. If two devices redeem
  // the same link concurrently, only the first update can succeed.
  for(let attempt=0;attempt<3;attempt++) {
    const file=await apiGet("users.json");
    if(!file?.content||!file.sha) {
      throw new Error("Nelze ověřit jednorázové použití v users.json.");
    }

    const data=JSON.parse(decodeContent(file.content));
    const user=(Array.isArray(data.users)?data.users:[]).find(
      item=>typeof item.tokenHash==="string"&&item.tokenHash.toLowerCase()===tokenHash
    );

    if(!user||!isUserActive(user)) {
      throw new Error("Pozvánka už není platná nebo byl uživatel odebrán.");
    }
    if(user.inviteUsedAt) {
      throw new Error("Tato pozvánka už byla použita. Požádej správce o novou.");
    }
    if(
      user.inviteExpiresAt!==pendingInvite.inviteExpiresAt||
      user.firstName!==pendingInvite.firstName||
      user.lastName!==pendingInvite.lastName||
      user.role!==pendingInvite.role
    ) {
      throw new Error("Údaje pozvánky neodpovídají záznamu uživatele.");
    }

    user.inviteUsedAt=new Date().toISOString();
    const response=await fetch(apiUrl("users.json"),{
      method:"PUT",
      headers:apiHeaders(),
      body:JSON.stringify({
        message:"Potvrzení jednorázové pozvánky",
        content:encodeContent(JSON.stringify(data,null,2)),
        sha:file.sha,
        branch:profile().branch||"main"
      })
    });
    const result=await response.json();

    if(response.ok) {
      usersData=data;
      usersFileSha=result.content?.sha||file.sha;
      return;
    }

    if(response.status===409) continue;
    throw new Error(result.message||`Pozvánku se nepodařilo označit jako použitou (${response.status}).`);
  }

  throw new Error("Pozvánka nebo seznam uživatelů se právě změnil. Odkaz znovu otevři a zkus to ještě jednou.");
}

async function showPendingInviteDialog() {
  if(!pendingInvite&&!pendingInviteError) return;

  const dialog=$("inviteDialog");

  if(!dialog) {
    console.warn("Pozvánkový dialog nebyl nalezen.");
    setState("Pozvánka čeká na zobrazení");
    return;
  }

  const inviteName=$("inviteName");
  const inviteRole=$("inviteRole");
  const inviteCreatorName=$("inviteCreatorName");
  const saveStatus=$("inviteSaveStatus");

  if(inviteName) inviteName.textContent=pendingInvite?`${pendingInvite.firstName} ${pendingInvite.lastName}`:"—";
  if(inviteRole) inviteRole.textContent=pendingInvite?roleLabel(pendingInvite.role):"—";
  if(inviteCreatorName) inviteCreatorName.textContent=pendingInvite?.invitedBy||"správce skladu";
  const saveButton=$("saveInvite");
  if(saveButton) {
    saveButton.disabled=!pendingInvite;
    saveButton.textContent=isMobileDevice()&&!window.safinaIsStandalone?.()
      ?"Přidat na plochu a přihlásit"
      :"Přihlásit";
  }

  if(saveStatus) {
    saveStatus.textContent=pendingInviteError||"";
  }

  if(!dialog.open) {
    openDialog(dialog);
  }
}




async function offerInviteInstall() {
  const help=$("inviteInstallHelp");
  if(!help) return;

  help.classList.remove("hidden");
  const installPrompt=window.safinaInstallPrompt;

  if(installPrompt) {
    try {
      await installPrompt.prompt();
      const choice=await installPrompt.userChoice;
      window.safinaInstallPrompt=null;
      help.textContent=choice?.outcome==="accepted"
        ?"Instalace je připravena. Otevři Safinu ikonou na ploše; pozvánka se dokončí automaticky."
        :"Instalaci můžeš spustit později z nabídky prohlížeče. Pozvánku zatím nezavírej.";
    } catch(error) {
      help.textContent="V nabídce prohlížeče zvol Nainstalovat aplikaci nebo Přidat na plochu. Potom otevři Safinu z ikony; pozvánka se dokončí automaticky.";
    }
    return;
  }

  const userAgent=navigator.userAgent||"";
  if(/iPhone|iPad|iPod/i.test(userAgent)||(/Macintosh/i.test(userAgent)&&navigator.maxTouchPoints>1)) {
    help.textContent="V Safari klepni na Sdílet → Přidat na plochu → Přidat. Pokud se zobrazí volba Otevřít jako webovou aplikaci, nech ji zapnutou. Po otevření ikony se pozvánka dokončí automaticky.";
  } else {
    help.textContent="V nabídce prohlížeče zvol Nainstalovat aplikaci nebo Přidat na plochu. Potom otevři Safinu z ikony; pozvánka se dokončí automaticky.";
  }
}

async function saveInvite() {
  if(!pendingInvite) return;

  if(isMobileDevice()&&!window.safinaIsStandalone?.()) {
    await offerInviteInstall();
    return;
  }

  const button=$("saveInvite");
  if(!button) return;

  const oldProfile=profile();

  button.disabled=true;
  button.textContent="Připojuji…";

  const saveStatus=$("inviteSaveStatus");
  if(saveStatus) {
    saveStatus.textContent="Ověřuji platnost pozvánky…";
  }

  try {
    localStorage.setItem(
      PROFILE_KEY,
      JSON.stringify({token:pendingInvite.token})
    );

    await verifyPendingInvite();

    if(saveStatus) {
      saveStatus.textContent="Ověřuji přístup do skladu…";
    }

    const allowed=await loadAll();

    if(!allowed) {
      throw new Error(
        currentAccessStatus==="deactive"
          ? "Účet je deaktivován."
          : "Přístup k účtu byl odebrán."
      );
    }

    if(saveStatus) {
      saveStatus.textContent="Označuji pozvánku jako použitou…";
    }
    await consumePendingInvite();

    const name=`${pendingInvite.firstName} ${pendingInvite.lastName}`;

    history.replaceState(null,"",location.pathname+location.search);
    pendingInvite=null;

    $("inviteDialog")?.close();

    toast(`Přístup pro ${name} byl uložen.`);

    updateUserSettings();
    void maybeShowPushSetupDialog();

  } catch(e) {
    if(oldProfile.token) {
      localStorage.setItem(PROFILE_KEY,JSON.stringify(oldProfile));
      try {
        await loadAll();
      } catch {}
    } else {
      localStorage.removeItem(PROFILE_KEY);
      currentRole="read";
      currentUser=null;
      currentUserTokenHash=null;
      currentLastLogin=null;
      currentAccessStatus="";
      parts=[];
      historyItems=[];
      wishlistItems=[];
      orderItems=[];
      movementRequests=[];
      pushSubscriptionItems=[];
      fileState={data:null,history:null,wishlist:null,orders:null,movementRequests:null,pushSubscriptions:null};
      updateIdentity();
      applyPermissions();
      render();
    }

    if(saveStatus) {
      saveStatus.textContent=
        `Přístup se nepodařilo uložit: ${e.message}`;
    }

    toast(`Pozvánku se nepodařilo aktivovat: ${e.message}`);

  } finally {
    button.disabled=false;
    button.textContent=isMobileDevice()&&!window.safinaIsStandalone?.()
      ?"Přidat na plochu a přihlásit"
      :"Přihlásit";
  }
}

async function logout() {
  if(movementSavePending||movementSaveRunning) {
    toast("Před odhlášením počkej, až se pohyby uloží na GitHub.");
    return;
  }

  if(!confirm("Opravdu se chceš odhlásit z tohoto zařízení? Pro další přihlášení bude potřeba znovu vložit GitHub token.")) {
    return;
  }

  localStorage.removeItem(PROFILE_KEY);
  await clearWarehouseCache();
  window.location.reload();
}


// =========================================================
// SPRÁVA UŽIVATELŮ
// =========================================================

let usersListOrder=null;
let usersListSeparatorHash=null;

async function openUsers(mode="list") {
  if(!isAdmin()) {
    return;
  }

  const settingsDialog=$("settingsDialog");
  const listDialog=$("listUsersDialog");
  const addDialog=$("addUserDialog");

  if(!listDialog||!addDialog) {
    toast("Chybí dialog správy uživatelů. Zkontroluj list-users.html a add-user.html.");
    return;
  }

  try {
    await refreshUsers();

    if(settingsDialog?.open) {
      settingsDialog.close();
    }

    if(mode==="list") {
      if(addDialog.open) {
        addDialog.close();
      }

      if(!listDialog.open) {
        const ordered=sortUsersForDisplay(usersData);
        usersListOrder=ordered.map(item=>item.u.tokenHash);
        usersListSeparatorHash=ordered.find(item=>!item.active)?.u.tokenHash||null;
      }

      renderUsers();

      if(!listDialog.open) {
        openDialog(listDialog);
      }

      return;
    }

    if(mode==="add") {
      if(listDialog.open) {
        listDialog.close();
      }

      const userForm=$("userForm");
      const userSaveStatus=$("userSaveStatus");

      if(!userForm) {
        throw new Error("Chybí formulář pro přidání uživatele.");
      }

      userForm.reset();

      if(userSaveStatus) {
        userSaveStatus.textContent="";
      }

      if(!addDialog.open) {
        openDialog(addDialog,$("newUserFirst"));
      }

      const firstName=$("newUserFirst");

      if(firstName) {
        firstName.focus();
        firstName.scrollIntoView({
          behavior:"smooth",
          block:"center"
        });
      }
    }

  } catch(e) {
    toast(`Uživatele se nepodařilo načíst: ${e.message}`);
  }
}

async function refreshUsers() {
  const f=await apiGet("users.json");

  if(!f?.content) {
    throw new Error("Nelze načíst users.json.");
  }

  usersData=JSON.parse(decodeContent(f.content));
  usersFileSha=f.sha;

  if(!Array.isArray(usersData.users)) {
    usersData.users=[];
  }
}

function closeUsersDialog() {
  $("listUsersDialog")?.close();
}

function sortUsersForDisplay(data) {
  return data.users
    .map((u,index)=>({u,index,active:isUserActive(u),role:u.role}))
    .sort((a,b)=>{
      const isWajsarA=a.u.firstName==="Josef"&&a.u.lastName==="Wajsar";
      const isWajsarB=b.u.firstName==="Josef"&&b.u.lastName==="Wajsar";
      if(isWajsarA!==isWajsarB) return isWajsarA?-1:1;
      if(a.active!==b.active) return a.active?-1:1;

      const roleOrder={admin:0,write:1,supervisor:2,read:3};
      const ar=roleOrder[a.role]??99;
      const br=roleOrder[b.role]??99;
      if(ar!==br) return ar-br;

      return a.u.lastName.localeCompare(b.u.lastName,"cs")
        ||a.u.firstName.localeCompare(b.u.firstName,"cs");
    });
}

function renderUsers() {
  const list=$("usersList");

  if(!list) {
    toast("Chybí seznam uživatelů.");
    return;
  }

  const data=usersData;

  if(!usersListOrder) {
    const ordered=sortUsersForDisplay(data);
    usersListOrder=ordered.map(item=>item.u.tokenHash);
    usersListSeparatorHash=ordered.find(item=>!item.active)?.u.tokenHash||null;
  }

  const orderIndex=new Map(usersListOrder.map((hash,index)=>[hash,index]));
  const sorted=data.users
    .map((u,index)=>({u,index}))
    .sort((a,b)=>(orderIndex.get(a.u.tokenHash)??Number.MAX_SAFE_INTEGER)
      -(orderIndex.get(b.u.tokenHash)??Number.MAX_SAFE_INTEGER));

  if(sorted.length===0) {
    renderListInBatches(list,[],()=>null,$("emptyUsersTemplate").content.cloneNode(true));
  } else {
    renderListInBatches(list,sorted,(item,position)=>{
      const {u,index}=item;
      const fragment=document.createDocumentFragment();
      if(u.tokenHash===usersListSeparatorHash&&position>0) {
        const separator=document.createElement("div");
        separator.className="user-list-separator";
        fragment.append(separator);
      }

      const active=isUserActive(u);
      const row=$("userRowTemplate").content.firstElementChild.cloneNode(true);
      row.dataset.index=index;
      row.querySelector(".user-row-info strong").textContent=`${u.lastName} ${u.firstName}`;
      const status=row.querySelector(".user-status");
      status.classList.add(active?"active":"inactive");
      status.querySelector(".user-status-label").textContent=active?"Aktivní":"Deaktivováno";
      row.querySelector(".user-role-label").textContent=`| ${roleLabel(u.role)}`;
      row.querySelector(".user-role").value=u.role;
      const toggle=row.querySelector(".user-toggle");
      toggle.textContent=toggle.dataset[active?"labelActive":"labelInactive"];
      fragment.append(row);
      return fragment;
    },null);
  }

  list.onchange=async event=>{
    const el=event.target.closest?.(".user-role");
    if(!el||!list.contains(el)) return;
    const i=Number(el.closest(".user-row").dataset.index);
    const user=data.users[i];
    const requestedRole=el.value;
    const ownHash=await sha256Token(profile().token);

    if(user.tokenHash===ownHash&&requestedRole!=="admin") {
      el.value=user.role;
      toast("Roli právě přihlášeného správce nelze změnit.");
      return;
    }

    if(
      user.role==="admin"&&
      requestedRole!=="admin"&&
      isUserActive(user)&&
      data.users.filter(x=>x.role==="admin"&&isUserActive(x)).length===1
    ) {
      el.value=user.role;
      toast("Nelze odebrat roli poslednímu aktivnímu správci.");
      return;
    }

    const tokenHash=user.tokenHash;
    el.disabled=true;
    try {
      await persistUserChange(tokenHash,(nextData,nextUser)=>{
        nextUser.role=requestedRole;
      });
      toast("Role uživatele byla uložena.");
    } catch(error) {
      toast(`Změnu role se nepodařilo uložit: ${error.message}`);
      try { await refreshUsers(); } catch {}
    }
    renderUsers();
  };

  list.onclick=async event=>{
    const toggle=event.target.closest?.(".user-toggle");
    if(toggle&&list.contains(toggle)) {
      const i=Number(toggle.closest(".user-row").dataset.index);
      const user=data.users[i];
      const ownHash=await sha256Token(profile().token);

      if(user.tokenHash===ownHash) {
        toast("Vlastní účet správce nelze deaktivovat.");
        return;
      }

      const active=isUserActive(user);
      if(
        active&&
        user.role==="admin"&&
        data.users.filter(x=>x.role==="admin"&&isUserActive(x)).length===1
      ) {
        toast("Nelze deaktivovat posledního aktivního správce.");
        return;
      }

      const tokenHash=user.tokenHash;
      const actionButton=toggle;
      try {
        await withButtonLoading(actionButton,active?"Deaktivuji…":"Aktivuji…",async()=>{
          await persistUserChange(tokenHash,(nextData,nextUser)=>{
            nextUser.status=active?"deactive":"active";
          });
        });
        toast(active?"Uživatel byl deaktivován.":"Uživatel byl aktivován.");
      } catch(error) {
        toast(`Změnu stavu se nepodařilo uložit: ${error.message}`);
        try { await refreshUsers(); } catch {}
      }
      renderUsers();
      return;
    }

    const remove=event.target.closest?.(".user-remove");
    if(remove&&list.contains(remove)) {
      const i=Number(remove.closest(".user-row").dataset.index);
      const u=data.users[i];

      if(!confirm(`Odebrat uživatele ${u.firstName} ${u.lastName}?`)) {
        return;
      }

      if(u.tokenHash===await sha256Token(profile().token)) {
        toast("Nemůžeš odebrat právě přihlášený účet.");
        return;
      }

      if(
        u.role==="admin"&&
        isUserActive(u)&&
        data.users.filter(x=>x.role==="admin"&&isUserActive(x)).length===1
      ) {
        toast("Nelze odebrat posledního aktivního správce.");
        return;
      }

      remove.disabled=true;
      const rowToggle=remove.closest(".user-row")?.querySelector(".user-toggle");
      try {
        await withButtonLoading(rowToggle,"Odstraňuji…",async()=>{
          await persistUserChange(u.tokenHash,(nextData,nextUser,nextUserIndex)=>{
            nextData.users.splice(nextUserIndex,1);
          });
        });
        toast("Uživatel byl odebrán.");
      } catch(error) {
        toast(`Uživatele se nepodařilo odebrat: ${error.message}`);
        try { await refreshUsers(); } catch {}
      }
      renderUsers();
    }
  };
}

async function persistUserChange(tokenHash,mutate) {
  if(!isAdmin()) throw new Error("Tato akce je dostupná jen správci.");

  return enqueueCommit(async()=>{
    await refreshUsers();
    const next=JSON.parse(JSON.stringify(usersData));
    const index=next.users.findIndex(user=>user.tokenHash===tokenHash);
    if(index<0) throw new Error("Uživatel už v seznamu není. Obnov seznam.");

    const ownHash=await sha256Token(profile().token);
    const target=next.users[index];
    mutate(next,target,index);

    const ownUser=next.users.find(user=>user.tokenHash===ownHash);
    if(!ownUser||ownUser.role!=="admin"||!isUserActive(ownUser)) {
      throw new Error("Vlastní účet správce musí zůstat aktivní.");
    }
    if(!next.users.some(user=>user.role==="admin"&&isUserActive(user))) {
      throw new Error("Nelze odebrat posledního aktivního správce.");
    }

    const original=usersData;
    usersData=next;
    try {
      await saveUsers();
    } catch(error) {
      usersData=original;
      throw error;
    }
  });
}

async function saveUsers() {
  if(!isAdmin()) {
    throw new Error();
  }

  const sha=await writeFile(
    "users.json",
    JSON.stringify(usersData,null,2),
    usersFileSha
  );

  usersFileSha=sha;
}

async function saveUser(e) {
  e.preventDefault();

  if(!isAdmin()) {
    return;
  }

  const firstName=$("newUserFirst").value.trim();
  const lastName=$("newUserLast").value.trim();
  const role=$("newUserRole").value;
  const token=$("newUserToken").value.trim();
  const button=$("saveUserButton");

  $("userSaveStatus").textContent="";

  if(!firstName||!lastName||!token) {
    $("userSaveStatus").textContent="Vyplň jméno, příjmení a GitHub token.";
    return;
  }

  try {
    await withButtonLoading(button,"Ukládám…",async()=>{

      const tokenHash=await sha256Token(token);

      if(usersData.users.some(u=>u.tokenHash===tokenHash)) {
        throw new Error("Tento token už je přiřazen jinému uživateli.");
      }

      const inviteExpiresAt=new Date(
        Date.now()+APP_CONFIG.inviteValidityMinutes*60*1000
      ).toISOString();

      const user={
        tokenHash,
        firstName,
        lastName,
        role,
        status:"active",
        inviteExpiresAt,
        inviteUsedAt:null
      };

      usersData.users.push(user);

      try {
        await saveUsers();
      } catch(writeError) {
        usersData.users.pop();
        throw writeError;
      }

      const invite=base64UrlEncode(
        JSON.stringify({
          token,
          firstName,
          lastName,
          role,
          inviteExpiresAt,
          invitedBy:currentUser
            ? `${currentUser.firstName} ${currentUser.lastName}`.trim()
            : "správce skladu"
        })
      );

      const inviteUrl=new URL("index.html",location.href);
      inviteUrl.hash=`invite=${invite}`;
      const url=inviteUrl.href;

      $("inviteLink").value=url;
      $("inviteValidityMinutes").textContent=APP_CONFIG.inviteValidityMinutes;
      $("newUserToken").value="";

      const addDialog=$("addUserDialog");
      if(addDialog?.open) {
        await new Promise(resolve=>{
          addDialog.addEventListener("close",resolve,{once:true});
          addDialog.close();
        });
      }

      await new Promise(resolve=>requestAnimationFrame(resolve));
      const inviteDialog=$("sendInviteDialog");
      openDialog(inviteDialog);
      requestAnimationFrame(()=>$("copyInvite")?.focus());

      $("userSaveStatus").textContent=
        `Uživatel ${firstName} ${lastName} byl uložen do soukromého GitHub repozitáře. Pozvánka je platná ${APP_CONFIG.inviteValidityMinutes} min.`;

      renderUsers();

      toast("Uživatel byl uložen do GitHubu. Pozvánka je připravena.");

    });

  } catch(err) {
    $("userSaveStatus").textContent=`Uložení se nezdařilo: ${err.message}`;
    toast(`Uložení se nezdařilo: ${err.message}`);
  }
}

async function copyNewUserTokenName() {
  const firstName=$("newUserFirst")?.value.trim()||"";
  const lastName=$("newUserLast")?.value.trim()||"";

  if(!firstName||!lastName) {
    toast("Nejdřív vyplň jméno a příjmení.");
    return;
  }

  window.open(
    "https://github.com/settings/personal-access-tokens/new",
    "_blank",
    "noopener,noreferrer"
  );

  const toAscii=value=>value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"")
    .replace(/\s+/g,"_");
  const tokenName=`safina_Warehouse_${toAscii(lastName)}_${toAscii(firstName)}`;

  try {
    await navigator.clipboard.writeText(tokenName);
  } catch {
    const helper=document.createElement("textarea");
    helper.value=tokenName;
    helper.setAttribute("readonly","");
    helper.style.position="fixed";
    helper.style.opacity="0";
    document.body.appendChild(helper);
    helper.select();
    const copied=document.execCommand("copy");
    helper.remove();

    if(!copied) {
      toast("Název tokenu se nepodařilo zkopírovat. Zadej jej na GitHubu ručně.");
      return;
    }
  }

  toast(`Název tokenu zkopírován: ${tokenName}`);
}

async function copyInviteLink() {
  const value=$("inviteLink").value;

  if(!value) return;

  try {
    await navigator.clipboard.writeText(value);
    toast("Odkaz na pozvánku byl zkopírován.");

  } catch(e) {
    $("inviteLink").focus();
    $("inviteLink").select();

    const ok=document.execCommand("copy");

    toast(
      ok
        ? "Odkaz na pozvánku byl zkopírován."
        : "Odkaz označen. Zkopíruj jej ručně."
    );
  }
}


async function shareInviteLink() {
  const url=$("inviteLink").value;

  if(!url) return;

  if(!url.includes("#invite=")) {
    toast("Pozvánkový odkaz není platný.");
    return;
  }

  const name=`${$("newUserFirst").value.trim()} ${$("newUserLast").value.trim()}`.trim();

  const shareData={
    title:"Pozvánka do skladové aplikace",
    text:`Ahoj${name?` ${name}`:""}, zde je tvůj přístup do skladové aplikace.

Otevři odkaz a zvol Přihlásit nebo Přidat na plochu a přihlásit:

${url}`
  };

  try {
    if(navigator.share) {
      await navigator.share(shareData);
      toast("Pozvánka byla předána ke sdílení.");
      $("sendInviteDialog")?.close();
    } else {
      await navigator.clipboard.writeText(shareData.text);
      toast("Pozvánka byla zkopírována.");
      $("sendInviteDialog")?.close();
    }
  } catch(e) {
    if(e.name==="AbortError") return;

    try {
      await navigator.clipboard.writeText(shareData.text);
      toast("Pozvánka byla zkopírována.");
      $("sendInviteDialog")?.close();
    } catch(copyError) {
      toast("Pozvánku se nepodařilo sdílet ani zkopírovat.");
    }
  }
}


