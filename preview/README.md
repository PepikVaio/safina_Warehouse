# Náhled oken Safina Warehouse

Otevři `preview/` přes místní HTTP server. V kořenové složce projektu spusť:

```sh
python3 -m http.server 8000
```

Pak navštiv <http://localhost:8000/preview/>.

Nabídka obrazovek a dialogů se načítá z polí `viewFiles` a `dialogFiles` v hlavním `index.html`. Když do aplikace přidáš novou obrazovku nebo dialog a přidáš jeho cestu do příslušného seznamu, objeví se automaticky i v preview. Náhled používá HTML a všechny CSS soubory odkazované hlavní aplikací, takže změny vzhledu se projeví bez kopírování.

Formuláře a tabulky se doplní fiktivními údaji z `mock-data.json`. Produkční JavaScript se v preview nespouští: tlačítka neukládají změny, nepoužívá se GitHub ani přihlašovací tokeny a kamera zůstává vypnutá. Preview slouží k prohlížení aktuálních oken aplikace s ukázkovými daty.

## Tip: zapamatování oprávnění ke kameře na iPhonu

Pokud se aplikace při každém skenování znovu ptá na kameru, otevři ji přímo v Safari. V nabídce stránky u adresního řádku zvol **Nastavení webové stránky → Kamera → Povolit**. Safari si oprávnění může zapamatovat pro konkrétní web. Aplikaci otevírej vždy na stejné adrese a ve stejném prohlížeči; jiné vestavěné okno nebo jiná adresa může mít vlastní oprávnění.
