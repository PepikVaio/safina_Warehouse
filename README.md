# Sklad náhradních dílů

Webová aplikace používá GitHub Pages pro rozhraní a soukromý repozitář `PepikVaio/safina_Warehouse_Data` pro skladová data, historii, uživatele a obrázky.

## Soubory
- `index.html` – struktura aplikace
- `app.js` – práce s GitHub API a skladovou evidencí
- `style.css` – vzhled

## Ikony
Ikony pocházejí z [Lucide](https://lucide.dev/icons), používají licenci [ISC](https://github.com/lucide-icons/lucide/blob/main/LICENSE) a jsou uložené jako SVG v `assets/icons/` nebo přímo v HTML.

## Nasazení
Nahraď soubory ve veřejném repozitáři `PepikVaio/safina_Warehouse`. Soukromý repozitář `safina_Warehouse_Data` neměň; aplikace do něj ukládá data přes GitHub API.

## Push oznámení na mobil
Oznámení používají GitHub Actions v tomto veřejném repozitáři. Action každých pět minut kontroluje nové čekající pohyby v soukromém datovém repozitáři a posílá Web Push přímo na zařízení Adminů a uživatelů Write. Nepoužívá se Firebase ani samostatný server. GitHub Pages sám neumí přijímat registrace zařízení ani spouštět úlohy na pozadí; registrace se proto ukládá jako `push-subscriptions.json` do soukromého datového repozitáře. Soubor se vytvoří při prvním zapnutí oznámení.

### Jednorázové nastavení správce
Po nahrání souborů do veřejného repozitáře otevři **Settings → Secrets and variables → Actions** a nastav:

**Repository secrets**
- `WAREHOUSE_READ_TOKEN` – Fine-grained token správce s oprávněním **Contents: Read-only** pouze pro `PepikVaio/safina_Warehouse_Data`. Action jej používá pouze ke čtení `movement-requests.json`, `users.json` a odběrů zařízení.
- `SAFINA_VAPID_PRIVATE_KEY` – celý obsah soukromého VAPID klíče v PEM formátu. Je připraven lokálně v souboru `/private/tmp/safina-vapid-private.pem`; jeho obsah vlož do tohoto secretu a potom místní soubor smaž. Tento klíč nikdy nenahrávej do repozitáře.

**Repository variables**
- `SAFINA_APP_URL` – úplná veřejná adresa GitHub Pages zakončená lomítkem, například `https://pepikvaio.github.io/safina_Warehouse/`. Použije se při klepnutí na oznámení.
- `SAFINA_VAPID_SUBJECT` – kontaktní adresa ve formátu `mailto:...` nebo veřejná URL.
- `SAFINA_WAREHOUSE_BRANCH` – výchozí větev soukromého datového repozitáře; pokud ji nevyplníš, použije se `main`.

V **Settings → Actions → General → Workflow permissions** povol workflow zápis do veřejného repozitáře. Zapisuje pouze otisky doručení do `.github/safina-push-state.json`, aby se stejné upozornění neposílalo opakovaně. Workflow běží podle plánu nebo ručně po volbě **Actions → Warehouse push notifications → Run workflow**. Při prvním ručním spuštění ověř, že nejsou chybějící secrets nebo variables.

Uživatelé nepotřebují GitHub účet ani přístup ke GitHub Actions. Pro aktivaci použijí svůj stávající přístup aplikace. Jejich účet Admin nebo Write musí mít, stejně jako u ostatních skladových zápisů, oprávnění Contents: Read and write v soukromém datovém repozitáři. Zařízení Reader a Supervisor se do schvalovacích push oznámení neregistrují. Odběr je svázán s otiskem tokenu a Action při každém běhu ověřuje, že uživatel je stále aktivní a má roli Admin nebo Write.

### Zapnutí na iPhonu
1. Otevři stránku aplikace v Safari.
2. Klepni na **Sdílet → Přidat na plochu**. Otevři aplikaci novou ikonou na ploše; oznámení na iPhonu fungují pro nainstalovanou webovou aplikaci od iOS 16.4.
3. V aplikaci otevři své jméno, klepni na **Zapnout oznámení** a v systémovém okně zvol **Povolit**.
4. Pro ověření odešli testovací pohyb jako Supervisor a počkej na další běh GitHub Actions. Plánované spuštění může GitHub zpozdit; běžně tedy oznámení přijde do pěti minut, ne okamžitě.

Při klepnutí na push se otevře aplikace v dialogu notifikací. Text na zamčené obrazovce neuvádí název dílu ani jméno uživatele. Pro vypnutí otevři své jméno → **Vypnout oznámení**. Push se posílá přes nativní push službu prohlížeče/zařízení (na iPhonu Apple Push Notification service); tato doručovací služba je nutnou součástí Web Push, není to server třetí strany provozující skladová data.

## Uživatelé
Správce může v aplikaci spravovat uživatele. U každého se ukládá pouze SHA-256 otisk jeho GitHub tokenu do `users.json`. Samotný token je součástí osobní pozvánky, aby se nový uživatel nemusel přihlašovat ke GitHubu. Pozvánkový odkaz je proto citlivý údaj a musí se posílat soukromě.

Role:
- `read` – prohlížení bez množství a umístění, bez historie, objednávek a skladových zápisů
- `supervisor` – zadá příjem nebo výdej ke schválení; nemůže měnit karty ani spravovat uživatele
- `write` – skladové operace a schvalování pohybů; bez správy uživatelů
- `admin` – všechny funkce včetně správy uživatelů

Pohyby Supervisorů se ukládají do `movement-requests.json` v soukromém repozitáři `safina_Warehouse_Data`; soubor se vytvoří při prvním požadavku. Admin nebo Write požadavek schválí či zamítne. Tokeny musí mít přístup k repozitáři `safina_Warehouse_Data`. Pro role `supervisor`, `write` a `admin` je kvůli zápisu potřeba oprávnění Contents: Read and write; pro `read` stačí Contents: Read-only.

## Poznámka k zabezpečení
GitHub Fine-grained token s Contents: Read and write může přes GitHub API měnit všechny soubory v daném repozitáři, včetně `users.json`. Role v aplikaci omezuje ovládací prvky uživatelského rozhraní, nikoli samotná oprávnění tokenu GitHubu.

## Tip: zapamatování oprávnění ke kameře na iPhonu
Pokud se aplikace při každém skenování znovu ptá na kameru, otevři ji přímo v Safari. V nabídce stránky u adresního řádku zvol **Nastavení webové stránky → Kamera → Povolit**. Safari si oprávnění může zapamatovat pro konkrétní web. Aplikaci otevírej vždy na stejné adrese a ve stejném prohlížeči; jiné vestavěné okno nebo jiná adresa může mít vlastní oprávnění.
