# Sklad náhradních dílů

Webová aplikace používá GitHub Pages pro rozhraní a soukromý repozitář `PepikVaio/safina_Warehouse_Data` pro skladová data, historii, uživatele a obrázky.

## Soubory
- `index.html` – struktura aplikace
- `app.js` – práce s GitHub API a skladovou evidencí
- `style.css` – vzhled

## Ikony
Ikony pocházejí z [Lucide](https://lucide.dev/icons), používají licenci [ISC](https://github.com/lucide-icons/lucide/blob/main/LICENSE) a jsou uložené jako SVG v `assets/icons/` nebo přímo v HTML. Zvoneček notifikací používá `bell.svg` a `bell-ring.svg`.

## Nasazení
Nahraď soubory v tomto ZIPu ve veřejném repozitáři `PepikVaio/safina_Warehouse`. Soukromý repozitář `safina_Warehouse_Data` neměň; aplikace do něj ukládá data přes GitHub API.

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
