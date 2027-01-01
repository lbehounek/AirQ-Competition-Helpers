# Soubor projektu — návrh formátu

**Stav:** schváleno 2026-12-29 („.zip je ok, 2 ano, 3 ano“). Postaveno 2026-12-29: balíček `frontend/shared-project-file`, obrazovky na webu i ve Windows.
**Zadání:** rozhodnutí 2 z 2026-12-23 („2 ano“): jeden soubor projektu společný pro web i Windows.
**Podklad:** nález STO-16, návrh sdíleného jádra (R2, krok 4), stav `main` `d6b3b3c`.

## K čemu to je

```mermaid
flowchart LR
  W["Web<br/>soutěže v prohlížeči"] -- Uložit soutěž do souboru --> F[["Zavod.zip"]]
  F -- Otevřít soutěž ze souboru --> D["Windows<br/>knihovna soutěží"]
  D -- Uložit --> F
  F -- Otevřít --> W
  F --> B["záloha, druhý počítač, kolega"]
```

1. Práce na webu přežije vymazání dat prohlížeče.
2. Soutěž jde přenést z webu do Windows, zpět, i na jiný počítač, a vytiskne se tam totéž.
3. Soubor uložený dnes otevře i budoucí verze.

**Cílem není:** slučování dvou souborů, současná práce více lidí, ukládání na server, předání jen části soutěže.

## Co je v souboru

Obyčejný ZIP, i příponou. Fotky jsou uvnitř jako běžné JPG, takže se k nim dostanete i bez aplikace. Navržené jméno: `<název soutěže> <datum>.zip`.

ZIP svádí k rozbalení (Safari na Macu ho rozbalí sám). Proto aplikace pozná i soubor, který někdo rozbalil a zabalil znovu, včetně jedné složky navíc a souborů, které přidá macOS (`__MACOSX`, `.DS_Store`). Cizí ZIP odmítne větou, že to není uložená soutěž.

```
Zavod.zip
├─ manifest.json          kdo a kdy uložil, verze formátu, název, disciplína, seznam souborů s velikostí a kontrolním součtem
├─ editor.json            archy, kandidáti, fotky z mapy odebrané v editoru, ořezy a úpravy fotek
├─ map.json               trať, koridory, značky, písmena, volby
├─ route/original.kml     původní soubor trati (jen když existuje)
└─ photos/<id>.jpg|png    původní fotky, beze změny
```

| Není uvnitř | Proč |
|---|---|
| mapové klíče a nastavení aplikace | patří počítači, ne soutěži |
| pracovní složka a jiné cesty na disku | na jiném počítači neplatí a prozrazují jméno uživatele |
| náhledy fotek, předávací soubory mezi mapou a editorem | dopočítají se |
| hotová PDF | vytisknou se znovu |

## Rozhodnutí, která nejdou levně vrátit

### 1. ZIP, ne vlastní formát ani jeden velký JSON

| Možnost | Pro | Proti |
|---|---|---|
| **ZIP (doporučeno)** | otevře ho Windows i Mac bez aplikace; fotky se nekopírují přes paměť | potřebuje vlastní zápis a čtení |
| JSON s fotkami uvnitř | jeden `JSON.stringify` | o třetinu větší; stovky MB textu v paměti shodí kartu prohlížeče |
| složka místo souboru | nic se nebalí | na web ji nejde rozumně nahrát ani poslat |

Fotky se ukládají bez komprese (JPG se zmenšit nedá), JSON také. Zápis je pak jednoduchý a nevyžaduje **žádnou novou knihovnu**: hlavičky a kontrolní součty napíšeme sami, fotky se do výsledku jen odkazují. Čtení zvládne i soubor, který někdo rozbalil a zabalil znovu, a to přes `DecompressionStream`, který prohlížeč i Electron mají. Soubor nad 4 GB nebo bez podpory v prohlížeči se odmítne se srozumitelnou zprávou.

### 2. Formát má vlastní verzi, oddělenou od verze aplikace

- `manifest.json`: `{ "format": "airq-project", "formatVersion": 1, … }`.
- Novější číslo, než aplikace zná → „Soubor je z novější verze aplikace“, nic se neotevře. Starší číslo → převod po krocích 1 → 2 → 3; každý převod má test nad skutečným souborem té verze, který zůstává v repu navždy.
- **Verze 2 (2026-12-30)** = soutěž s tratí nakreslenou v aplikaci nebo s rozkreslenou tratí. Zapíše se, jen když v ní něco takového je; ostatní soubory zůstávají ve verzi 1 a otevře je i starší aplikace. V `map.json` přibyla pole `drawing` (z čeho je trať nakreslená) a `drawingDraft` (nedokončené kreslení). Je to nepovinný doplněk, verzi ale zvedá: starší aplikace by z takové trati četla úseky a koridory jinak a rozkreslenou trať by bez řeči zahodila. Poškozené pole se vynechá, trať a fotky se otevřou. **Známé omezení (2026-12-31):** pravidla nastavená k trati ze souboru jsou také v poli `drawing`, ale soubor zůstává ve verzi 1. Starší aplikace ho otevře, trať spočítá stejně a pravidla bez řeči vynechá. Verzi kvůli tomu nezvedáme: pravidla nic netisknou a soubor by se ve starší aplikaci neotevřel vůbec. Příručka to říká (5.1).
- **List mapy (2027-01-01)** = nepovinné pole `mapSheet` v `map.json`: střed listu (`lng`, `lat`), `paper`, `orientation`, `scale`, `marginNm`. **Verzi formátu nezvedá.** Starší aplikace pole nezná, nechá ho stranou jako každé neznámé pole a soutěž otevře celou, jen bez listu; nic, co se tiskne nebo počítá z trati, na listu nezávisí. Nepoužitelný list (i s papírem, který zná až novější verze) se vynechá a zbytek se otevře, u souboru zvenku také. Test: `shared-project-file/__tests__/mapSheet.test.ts`.
- Přidání nepovinného pole jinak verzi nezvedá. Změna významu nebo odebrání ano.
- Nová hodnota v uzavřeném seznamu (příznak fotky, barva kroužku, disciplína) verzi také nezvedá. Starší aplikace o souboru, který ji používá, řekne „z novější verze aplikace“, ne „poškozený“; ostatní soubory otevře dál. Hodnoty se ze seznamů neodebírají. (Doplněno 2026-12-29 po kontrole.)
- Dnešní `session.version` počítá úpravy, **není** to verze dat. Do souboru se nepřenáší jako verze.

### 3. Uvnitř je popsaný formát, ne otisk úložiště

`editor.json` a `map.json` mají vlastní typ a zapisuje je převodní funkce. Kdyby se kopírovaly soubory z disku tak, jak leží, každá změna ukládání by rozbila staré soubory. Dopočítatelné věci (koridory) v souboru zůstávají: starý soubor má vytisknout totéž, co když vznikl, i když se výpočet mezitím opraví. Aplikace při otevření nic tiše nepřepočítá.

### 4. Otevření nikdy nic nepřepíše napůl

1. Celý soubor se nejdřív zkontroluje (manifest, seznam, součty, každá fotka je opravdu JPG/PNG).
2. Zapíše se do **nové** soutěže s novým číslem; do seznamu se přidá až nakonec.
3. **Windows:** vždy přibude nová soutěž. Stejný název dostane dovětek „(2)“.
4. **Web:** stejně jako ve Windows, nic se nemaže. Dosavadní soutěž zůstane mezi staršími. (Rozhodnutí z 2026-12-30; původní návrh ji po dotazu mazal.)
5. Přerušení v kterémkoli kroku nechá původní soutěž nedotčenou.

Poškozená nebo chybějící fotka soubor nezablokuje: aplikace vypíše, které chybí, a nechá volbu na uživateli. Poškozený `map.json` nebo `editor.json` otevření zastaví.

## Bezpečnost

Soubor může přijít od kohokoli, bere se jako cizí vstup.

| Hrozba | Obrana |
|---|---|
| jméno souboru typu `../../neco` | čtou se jen jména podle pevného vzoru; název na disku vzniká z čísla fotky, ne z archivu |
| malý soubor, který se rozbalí na desítky GB | strop na počet položek, velikost položky i součet; čtení se zastaví při překročení, nevěří se údaji v hlavičce |
| podstrčený obsah místo fotky | kontrola prvních bajtů, jen JPG a PNG |
| skript v názvu nebo popisku | texty jdou jen přes React; do KML se escapují |
| vyzrazení řešení posádkám | soubor obsahuje polohy fotek a answer sheet; okno Uložit to řekne jednou větou |

## Kde to v aplikaci bude

- **Úvodní stránka:** „Otevřít soutěž ze souboru“ vedle „Začít novou“; u soutěže „Uložit do souboru“. Na webu i ve Windows stejné.
- **Editor a mapa:** „Uložit soutěž do souboru“ v nabídce společné lišty. Nejdřív se počká na rozdělané ukládání.
- Při ukládání i otevírání je vidět průběh po fotkách a jde to zrušit.

Jak je to postavené (2026-12-29):

- **Soubor se nejdřív připraví, místo se vybírá až potom.** Prohlížeč vybraný soubor hned vyprázdní. Starší záloha by tak zmizela dřív, než by člověk dočetl, že v nové chybí tři fotky.
- **Web ví, že je soubor zapsaný, jen v Chrome a Edge**, kde ho zapisuje sama stránka. Jinde je to běžné stažení a prohlížeč neprozradí, jak dopadlo. Okno to řekne a po stažení se nic nemaže: prohlížeč čte fotky z úložiště až do konce stahování.
- **„Začít novou“ na webu** má tři volby: uložit a pokračovat, pokračovat bez uložení, zrušit. Nic nemaže, soutěž zůstává mezi staršími. U prázdné soutěže se neptá.
- **Windows** posílá velké soubory po částech přes hlavní proces. Přes text zabralo 100 fotek po 8 MB až 2 GB paměti, po částech 0,7 GB.
- **Okna jsou jedna pro všechny stránky** (`src/screens`), texty každého stavu v `cs.json` a `en.json` vedle nich.

## Ověření

- Společné testy nad oběma úložišti: uložit → otevřít → stejné archy, písmena, řádky answer sheetu a bajty fotek.
- Uložit na webu, otevřít v Electronu a naopak, ve skutečném prohlížeči.
- Vzorový soubor verze 1 v repu; CI ho otevře v každé další verzi.
- Poškozené soubory: useknutý, jiný ZIP, chybějící fotka, `../`, bomba, novější verze.
- Přerušení otevírání v každém kroku.
- 300 fotek po 8 MB: změřit čas a paměť na webu.

## Rozhodnutí vlastníka (Lukáš, 2026-12-29)

| # | Otázka | Rozhodnutí |
|---|---|---|
| 1 | Přípona | **`.zip`** (doporučení bylo `.airq`). |
| 2 | Web při „Začít novou“ nejdřív nabídne uložení dosavadní soutěže do souboru | **Ano.** |
| 3 | Otevírání dvojklikem ve Windows | **Později.** S příponou `.zip` ho nelze udělat rozumně: dvojklik na ZIP patří Průzkumníku. Znamenalo by to vlastní příponu. |
| 4 | Dosavadní soutěž po otevření souboru na webu | **Zůstane mezi staršími** (2026-12-30: „ano ma zustat mezi starsimi“). |
