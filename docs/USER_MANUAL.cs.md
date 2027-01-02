# AirQ Competition Helpers — Uživatelská příručka

Praktický návod pro **organizátory soutěží**, kteří připravují fotografický
materiál pro letecké soutěže FAI (letecká rally a přesné létání) a pro soutěže
ultralehkých letadel podle řádu LAA ČR. Pokrývá oba
nástroje od začátku do konce:

- **Trať a fotky** (Map Corridors) — nakreslete trať nebo ji nahrajte ze souboru, najděte
  a vytřiďte fotky na mapě, kategorizujte je a zvolte, kde se odpovědní list rozdělí na stránky.
- **Foto editor** (Photo Helper) — rozmístěte vybrané fotky do tiskových sad, dolaďte každý
  snímek a vyexportujte tisknutelné PDF.

Oba nástroje si data předávají automaticky, takže přirozený postup je
**Trať a fotky → Foto editor**. Vše se ukládá ve vašem počítači (bez účtu, bez
připojení k internetu); viz [Data a ukládání](#5-data-a-ukládání).

V obou nástrojích je nahoře stejná modrá lišta: **soutěž › Trať a fotky ›
Foto editor**. Kliknutím se mezi nimi přechází; aplikace předtím uloží poslední změny.
Vpravo vidíte, jestli je uloženo, přepnete jazyk a otazníkem spustíte prohlídku. Sama
se nespouští, při první návštěvě se jen nabídne. Pod třemi tečkami je uložení soutěže do souboru.

> 🇬🇧 English version: [USER_MANUAL.md](./USER_MANUAL.md).
> Technické pozadí a interní detaily najdete v
> [`photo-map-culling/guide.md`](./photo-map-culling/guide.md) a v rozhodnutích
> (ADR) v [`photo-map-culling/decisions.md`](./photo-map-culling/decisions.md).

---

## 1. Instalace a spuštění

1. Stáhněte ze stránky **Releases** na GitHubu projektu (Windows 10/11,
   64bitové) — jsou tam dva soubory:
   - `photo-helper-vX.Y.Z-setup.exe` — **doporučeno**; instaluje se jen pro
     aktuálního uživatele (bez oprávnění správce), lze zvolit složku a vytvoří
     zástupce na ploše a v nabídce Start.
   - `photo-helper-vX.Y.Z-portable.exe` — přenosná verze pro USB disky nebo
     počítače, kde nelze instalovat; při každém spuštění se rozbaluje, takže
     startuje pomaleji.

   Soutěže zůstanou zachovány i při přechodu z přenosné verze na instalátor —
   obě verze používají stejnou datovou složku.
2. Aplikace záměrně není podepsaná, takže při prvním spuštění Windows SmartScreen
   zobrazí *„Windows protected your PC"*. Klikněte na **More info → Run anyway**.
3. Otevře se úvodní stránka. Poprvé se zeptá na název soutěže; v horní liště je
   přepínač jazyka (čeština / angličtina).

### Další mapy (Mapbox token, nepovinné)

Trať a fotky fungují hned, stačí připojení k internetu. **Na webu** začíná nová soutěž na
mapě **Mapy.com**. **Aplikace pro Windows** Mapy.com zatím nemá, a tak začíná na **ESRI Streets**.
Mapu, kterou si vyberete, si soutěž pamatuje. Když ji aplikace nemá k dispozici, ukáže místo ní
jinou, ale vaši volbu nepřepíše. Pokud chcete v aplikaci pro Windows i mapy Mapbox,
vložte jednou v menu **Nastavení → Mapbox Token** svůj přístupový token Mapbox; uloží se
lokálně a používá se opakovaně.

Pokud máte Trať a fotky zrovna otevřené, zpráva nad mapou nabídne **Načíst znovu**.
Rozdělaná práce se nejdřív uloží a mapa potom použije nový token. K mapám bez tokenu se
vrátíte tak, že pole vymažete, uložíte a mapu načtete znovu. Soutěž uložená s mapou Mapbox
se pak zobrazí na Mapy.com, a kde nejsou, na mapě ESRI.

---

## 2. Volba soutěže a disciplíny

Soutěž se zakládá, přejmenovává a maže jen na úvodní stránce, ne v nástrojích.

- **Na webu** pracujete s jednou soutěží. Při první návštěvě zadáte název a disciplínu
  a rovnou začnete tratí. Příště úvodní stránka ukáže, co je hotové (trať, fotky na
  mapě, fotky bez polohy, fotky na listech), a zvýrazní krok, kterým pokračovat.
  **Začít novou soutěž** tu dosavadní nesmaže: najdete ji dole pod **Starší soutěže**.
- **V aplikaci pro Windows** je úvodní stránka stejná a ostatní soutěže máte na očích pod
  ní, v seznamu **Další soutěže**, s datem poslední změny a počtem fotek. Hláška *„Počet
  fotek se nepodařilo zjistit"* znamená, že složku soutěže nejde otevřít, ne že je
  soutěž prázdná. Tlačítkem
  **Otevřít** na soutěž přepnete; když jich je víc než 8, přibude hledání. Každá soutěž je
  samostatná a má své fotky, trať a nastavení.
  Nové soutěži můžete určit i **složku soutěže**: každé ukládání pak začne v ní. Složka
  je nepovinná a síťové složky použít nejde.
- Když některé soutěže nikdo neměnil déle než 30 dní nebo jich máte víc než 10,
  nabídne úvodní obrazovka **Vyčistit**. Vypíše každou soutěž s datem poslední
  změny, počtem fotek (nebo s tím, že se ho nepodařilo zjistit) a důvodem, proč ji nabízí, a smaže je až po potvrzení. Vybraná soutěž v seznamu nikdy
  není. Smazání je trvalé.
- Celou soutěž můžete mít v jednom souboru, viz [5.1](#51-soutěž-v-jednom-souboru).
- Zvolte **disciplínu**: **Rally** (dva odpovědní listy, List 1 / List 2),
  **Přesné létání** (jeden list) nebo **Ultralehké létání (UL)** podle řádu LAA ČR, u něhož
  vyberete i třídu (viz [3.9](#39-ultralehké-létání-ul-podle-řádu-laa-čr)). Disciplína mění, které
  ovládací prvky se zobrazí: například výběr rozdělení sad přesné létání nemá.

---

## 3. Map Corridors — hledání a třídění na mapě

### 3.1 Trať

Trať můžete **nakreslit** přímo do mapy, nebo **nahrát ze souboru**. Obojí nabídne prázdná
mapa a později tlačítka v liště nad ní.

#### Kreslení trati

1. Stiskněte **Nakreslit trať** a klikejte do mapy: SP, otočné body, FP. Názvy bodů
   doplňuje aplikace sama. S myší vidíte už před kliknutím, jak dlouhý další úsek bude.
   Přidávání skončíte klávesou **Enter** nebo **Esc**, nebo tlačítkem **Přidávat body**.
2. Klikněte na úsek a vyberte, kudy vede: **Rovně**, **Silnice**, **Polní cesta**,
   **Železnice**, **Řeka**, **Vysoké napětí** nebo **Kombinace**. Nabízí se jen to, na čem leží
   **oba body úseku**; jak je tam dostat, je [hned pod tímto postupem](#úsek-podél-silnice-řeky-železnice-nebo-vedení).
   Všechny možnosti vidíte najednou v mapě a u každé hned délku. Když na některou najedete
   myší, v mapě se zvýrazní. Data máme jen pro Česko, jinde vede úsek rovně. U úseků nad
   100 km trvá hledání několik sekund; mezitím můžete kreslit dál.
3. Úsek podél silnice nebo řeky je na začátku **bez koridoru**. Koridor mu zapnete
   přepínačem u úseku; u hodně klikaté řeky vyjde koridor s roztřepenými okraji.
4. Bod je tečka přesně na svém místě a vedle ní název. Kde by se názvy překrývaly, ukáže se název
   až po přiblížení. Bod posunete tažením, klávesa **Esc** při tažení ho nechá, kde byl. Nový bod vložíte do
   úseku tažením za plus, které se ukáže po najetí myší na čáru; na telefonu na úsek nejdřív
   klepněte. Vybraný bod smaže klávesa **Delete**. Na telefonu nebo klávesnicí můžete také
   posunout mapu a použít **Přidat bod doprostřed mapy** a **Přesunout bod na střed**. Každý
   krok vrátí **Zpět** (Ctrl+Z) a zopakuje **Znovu** (Ctrl+Shift+Z); tlačítka říkají, o který krok jde,
   třeba *„posunutí TP 3“*.
5. Stiskněte **Použít trať**. Aplikace spočítá koridory a brány a otevře mapu s fotkami.

##### Úsek podél silnice, řeky, železnice nebo vedení

Podél silnice vede úsek, jen když na ní **leží jeho začátek i konec** (do 25 m). Z bodu, který
na ní neleží, trať nikam neodskočí. Při kliknutí z větší výšky bod skoro nikdy přesně na silnici
není, a tak ho tam dostanete takto:

1. Klikněte body zhruba tam, kde je chcete mít, a vyberte úsek.
2. Pod cestami stojí, který bod kde neleží, třeba *„SP ani TP 1 neleží na silnici“*, a pod tím
   tlačítko **Posunout oba body na silnici (120 m a 40 m)**. Než ho stisknete, najeďte na něj
   myší: mapa kroužkem ukáže, kam se body posunou.
3. Po stisknutí se body posunou a úsek rovnou vede po silnici, bez koridoru jako vždy, když vede
   podle mapy. Jeden krok **Zpět** vrátí obojí.

Aplikace nabízí čáry do 1 km od bodu, které opravdu vedou k druhému bodu, nejbližší první;
zbylé jsou pod **Další možnosti**. Když nejbližší železnice nebo vedení k druhému bodu nevede,
zkusí i další za nimi. Sama žádný bod neposune. Když by posunutím přišel o svou cestu sousední
úsek, stojí to pod tlačítkem; aplikace to předem ověří.
Bod můžete na silnici posunout i sami, přiblížte si k tomu mapu.

- **„… vhodná cesta nevede“** znamená, že oba body na takové čáře leží, ale spojení mezi nimi
  aplikace nenašla, nebo by bylo velkou oklikou či by se trať musela vracet.
- **„Prvních 840 m vede úsek rovně, teprve potom podél silnice“** uvidíte u tratí ze starší
  verze, která k silnici vedla i přes pole. Takový úsek zůstane, jak je, dokud bod neposunete nebo nezvolíte
  **Vést rovně celý úsek**.

- **Najít letiště** (lupa v mapě) přesune mapu na letiště podle názvu, obce nebo kódu, třeba LKTB,
  a označí ho, dokud hledání nezavřete. Kreslení nové soutěže se otevře tam, kde jste kreslili
  naposledy; pamatuje si to jen tento prohlížeč.
- **Koridory v mapě** ukazují už při kreslení slabě zeleně koridory a brány, přesně takové,
  jaké trať po použití dostane. Mění se i během tažení bodu. Přepínač je nad seznamem úseků a
  prohlížeč si ho pamatuje. Úsek, u kterého se cesta teprve hledá, koridor ještě nemá.
- **Kurz a čas pro mapu a itinerář.** U rovných úseků je zeměpisný (pravý) kurz ve stupních, bez
  opravy na vítr a na deklinaci; sever je 360°. U úseků podél silnice, řeky a podobně kurz není.
  Když nad seznam napíšete traťovou **Rychlost** v uzlech, uvidíte u každého úseku i dohromady
  čas letu za bezvětří, bez času na zatáčky. Bez rychlosti se časy neukazují. Rychlost si pamatuje
  prohlížeč, do soutěže ani do souboru se neukládá.
- **Vést podél mapy** najde pro vaše body zajímavější trať podél silnic, řek, železnic a vedení.
  Návrh nejdřív jen ukáže: v mapě čárkovaně a ve zprávě, kolik úseků změní, o kolik bude trať
  delší a které úseky přijdou o koridor. Trať se změní, až stisknete **Použít návrh**. Úseky,
  které jste vybrali sami, a úseky ze souboru nechá, jak jsou; platí to i pro úsek, u kterého
  jste potvrdili **Rovně**, a pro úsek ze starší verze, který k silnici začíná přes pole. Úsek,
  který už podél něčeho vede, návrh nikdy nenarovná. Použitý návrh vrátíte jedním krokem **Zpět**,
  v liště nebo přímo ve zprávě. Navrhuje jen mezi body, které na silnici, řece, železnici nebo vedení
  leží. Kolik bodů na ničem neleží, napíše ve zprávě; posunete je u vybraného úseku.
- **Pravidla** hlídají délky úseků, jejich počet, celkovou délku a zatáčky podle rally,
  přesného létání nebo vlastních hodnot. Na začátku jsou vypnutá a trať jen komentují,
  nikdy nezakážou.
- **Letecké prostory** jsou v mapě od začátku. Tlačítkem vyberete, které mapa ukáže;
  **zakázané, omezené a nebezpečné ukazuje vždy** a vypnout je nejde. Když
  zrovna nepřidáváte body, kliknutí na prostor v mapě vypíše všechny, které na tom místě jsou,
  i s výškami. Prostor má v mapě obrys s jemným pruhem na vnitřní straně a mapu pod sebou
  ničím nezakrývá. Každý druh má svou čáru, stejnou jako ve výběru: plnou silnou zakázané,
  omezené a nebezpečné, plnou tenkou řízené, dlouhé čárky dočasné, tečky letiště a čárku
  s tečkou seskoky a paragliding. Vyplněné jsou jen **zakázané prostory**, světle červeně
  s řídkým šrafováním. Prostory, kterými trať prochází nebo na které ukážete myší, mají
  silnější obrys a tučnější jméno. Úseky se
  kontrolují proti všem: u úseku stojí jejich počet s ikonou nejzávažnějšího a zakázané jménem,
  celý seznam s výškami uvidíte po kliknutí na úsek. Dokud se prostory nenačtou, aplikace
  to píše. **Data jsou jen pro Česko** a jen o prostorech, které začínají pod 5 000 ft nebo
  FL 50. U úseku, který vede i do zahraničí, to aplikace napíše: že u něj žádný prostor není, tam
  nic neznamená. Slouží jen pro přípravu trati, před letem platí AIP a NOTAM. Stejné tlačítko je i na mapě s fotkami.
  Pod výběrem jsou také **Licence mapových dat**.
- Na telefonu na výšku má mapa skoro celou obrazovku a seznam trati je lišta dole. Táhněte ji
  nahoru, nebo na ni klepněte: ukáže se do poloviny a pak celý; z klávesnice šipkami. Klepnutí na
  bod nebo úsek v mapě ho otevře samo. Záložky aplikace jsou při kreslení schované, vrátí se po
  **Zavřít**.
- Na malé obrazovce se zprávy složí do jednoho řádku, celé je ukáže **Zobrazit**.
- Tlačítko **?** v horní liště ukáže při kreslení krátkou prohlídku jen k této obrazovce.
- Kreslení se ukládá samo. Když ho zavřete, mapa i úvodní stránka připomenou **rozkreslenou
  trať** a můžete pokračovat jindy. Vracet kroky se dá, dokud stránku nezavřete: i když mezitím
  kreslení zavřete nebo trať použijete.

##### Uložení a varianty trati

Rozkreslený stav se ukládá sám. **Varianta** je navíc pojmenovaná verze trati: uložíte si ji, zkusíte
jinou a kdykoli se k ní vrátíte, nebo je porovnáte.

- **Uložit** (Ctrl+S, na Macu ⌘S) poprvé nabídne název a uloží novou variantu. Potom ukládá změny do
  té, kterou máte na obrazovce. Přepsání vrátí **Zpět**, dokud stránku nezavřete.
- **Uložit jako novou variantu** (šipka vedle **Uložit**, nebo Ctrl+Shift+S) nechá tu původní, jak
  je. Variant může být nejvýš 12.
- Tlačítko s názvem varianty nad seznamem trati otevře **Varianty trati**. Každou tam můžete
  otevřít, porovnat, přejmenovat, duplikovat nebo smazat. **Použitá trať** označuje tu, podle které jsou
  koridory a fotky, **Na obrazovce** tu, kterou zrovna kreslíte, a **upraveno** to, že jste ji od uložení změnili.
- Než otevřete jinou variantu, aplikace se u změněné trati zeptá, jestli ji uložit. Otevření,
  smazání i **Vrátit k uložené** jdou vzít **Zpět**.
- **Porovnat** ukáže druhou trať v mapě šedou čárkovanou čarou a vedle sebe délky, úseky, které se
  liší, porušená pravidla, letecké prostory a fotky mimo koridor. Porovnání zůstane otevřené, i když
  trať dál upravujete.
- **Použít trať** použije to, co je na obrazovce. Do žádné varianty přitom nic nezapíše.
- Varianty jsou v tomto zařízení a v [souboru soutěže](#51-soutěž-v-jednom-souboru). Starší verze aplikace
  soubor s variantami neotevře.

#### List mapy

Tlačítko **List mapy** na mapě při kreslení (vpravo nahoře, pod volbou podkladové mapy) položí na
mapu list papíru. Co leží uvnitř rámu, vytisknete přesně v měřítku, například 1 km jako 5 mm.

- **První kliknutí** list rovnou položí: kolem trati, pokud už nějakou máte, jinak doprostřed
  mapy, a mapa se na něj přiblíží. Otočí ho na šířku nebo na výšku podle toho, jak se trať vejde
  lépe. List můžete položit i bez trati, jen abyste viděli, jaký kus krajiny mapa v daném měřítku
  ukáže.
- **Do středu mapy** přenese list tam, kam se právě díváte. **Přiblížit na list** nastaví mapu
  tak, aby byl vidět celý list; sama se mapa po změně papíru nebo měřítka nepohne.
- **Na mapě s fotkami** je rám listu také vidět. Položit, posunout a vytisknout ho lze v kreslení:
  otevře ho **Více → List mapy**.
- **Posunutí:** táhněte list za tmavý štítek **Posunout list** nad jeho levým horním rohem (když
  nahoře není místo, je pod levým dolním) nebo za hranu. Z klávesnice
  štítek posouvají šipky po 1 km, se Shiftem po 5 km. Mapa se pod listem posouvá a přibližuje jako
  dřív, list zůstává na svém místě. Kliknutí do mapy dál přidává body, i na hraně listu.
- **Papír, otočení a měřítko** vyberete v panelu: A4 nebo A3, na šířku nebo na výšku, měřítko
  1 : 200 000 (jako letecká mapa ČR), 1 : 250 000, 1 : 100 000 nebo 1 : 50 000. Štítek na rámu říká,
  kolik list pokryje, například „A4 · 1 : 200 000 · 57 × 40 km“.
- **Volný okraj u hrany** (0 až 10 NM) je čárkovaná čára uvnitř rámu. Body trati by do něj neměly
  zasahovat, aby na vytištěné mapě nebyly u samého kraje.
- **Co se nevešlo:** panel jmenuje body mimo list, body v okraji a úseky, které z listu vybíhají.
  **Ukázat** na ně posune mapu. Stejnou větu uvidíte i v seznamu trati, když je panel zavřený.
- **Umístit podle trati** dá list doprostřed trati a případně ho otočí. Když se trať nevejde,
  řekne to a poradí jiné měřítko nebo A3.
- **Zpět** (Ctrl+Z) vrací kroky s listem stejně jako kroky v trati, v pořadí, v jakém jste je dělali.
- **Tisk listu (PDF)** uloží stránku přesně velikosti papíru s tratí, body a jejich názvy, volitelně
  i s koridory. Na stránce je měřítko v km a NM a zdroj mapy. **Tiskněte ve skutečné velikosti
  (100 %)**, ne „přizpůsobit stránce“, jinak měřítko nesedí. Kolem mapy je 5 mm bílého okraje,
  protože většina tiskáren do kraje netiskne; rám na obrazovce ukazuje přesně to, co se vytiskne.
  Stránka má 300 DPI; podkladová mapa pod tratí 150 DPI, aby se názvy obcí daly na papíře přečíst.
  Mapa Mapy.com se netiskne, místo ní je mapa ESRI.
- List je **uspořádaný jako tištěná letecká mapa** (Lambertovo kuželové zobrazení, rovnoběžky 49° a
  51°) kolem poledníku, který prochází jeho středem. Stojí tedy rovně, sever je uprostřed stránky
  nahoře a jen jeho boky se k sobě nepatrně sbíhají jako poledníky. V Česku je měřítko přesné na
  0,02 %; daleko od střední Evropy panel upozorní, o kolik se liší.
- List patří k soutěži, ne k jedné trati ani variantě: zůstane na místě, i když trať změníte,
  otevřete jinou variantu nebo kreslení zavřete bez použití. Co leží mimo list, se počítá vždy
  z trati na obrazovce. Ukládá se sám a je i v souboru soutěže. **Odebrat list** ho smaže.

#### Změna trati

**Upravit trať** otevře i trať z KML nebo GPX. Při první změně trati ze souboru aplikace
řekne, že v exportu už nebudou jeho barvy a poznámky. Než změnu použije, vypíše, co se s ní
stane: které fotky a znaky budou mimo koridor nebo u jiného bodu, kde bude začínat List 2,
které názvy fotek a nadpisy listů už nebudou sedět. Fotky vypíše podle štítků; ty, které
štítek ještě nemají, podle úseku. Odmítnuté fotky a fotky otočných bodů nepočítá. Nabídne také přejmenování fotek podle nových bodů.

- **Fotky zůstanou, kde jsou.** Nic se nemaže ani neposouvá.
- Nadpisy listů v editoru aplikace jen oznámí, opravte je tam sami.
- Listy a PDF vytištěné před změnou neplatí, vytiskněte je znovu.
- **Zobrazit na mapě** ve zprávě po změně posune mapu na fotky a znaky, které jsou teď mimo
  koridor, a červeně je zvýrazní. Co přesunete, odmítnete nebo smažete, přestane být zvýrazněné.
- **Vrátit předchozí trať** funguje, dokud stránku nezavřete.

#### Trať ze souboru

Přetáhněte soubor trati **KML/GPX** na mapu. Map Corridors sestaví trať
(SP → TP1 … TPn → FP) a její navigační koridory. Otočné body, které z trati
načte, později řídí výběr, kde začíná List 2.

Mapa zobrazuje vždy jen jednu trať. Když přetáhnete několik souborů trati, použije se
první a aplikace ostatní vyjmenuje. Soubor, který je poškozený nebo neobsahuje trať,
nic nezmění: dosavadní trať zůstane. Pokud by soubor nahradil trať, kterou jste nakreslili
nebo máte rozkreslenou, aplikace se nejdřív zeptá.

Nahrávejte soubor, ve kterém je jen trať. Když jsou přes ni nakreslené tisíce dalších
čar, aplikace nedokáže sledovat nakreslené úseky a každý bere jako přímou spojnici dvou
bodů. Upozorní na to nad mapou; fotka u zakřiveného úseku pak může být změřená od
nesprávného otočného bodu.

Upozornění na trať jsou nad mapou v jednom řádku. Celá je ukáže tlačítko **Podrobnosti**.

Bod trati je tečka přesně na svém místě a název vedle ní. Fotku nebo znak název zakryje jen tehdy,
když pro něj jinde není místo.

Tlačítko **Ukázat celou trať** vlevo nahoře na mapě ukáže najednou trať i fotky kolem ní.
Zakázané, omezené a nebezpečné prostory jsou i na této mapě vždy. Další druhy přidáte vedlejším
tlačítkem **Letecké prostory**, stejně jako při kreslení.

V horní liště vidíte, jestli jsou změny **uložené**. Přechod na úvod nebo do editoru počká
na poslední uložení.

### 3.2 Import fotek

Přetáhněte dávku fotek **JPG/PNG** na stejné místo (rozřazení se řídí typem
souboru — žádné přepínání režimu):

- Fotky **s GPS v EXIF** se umístí jako šedé tečky v místě pořízení a mapa
  ukáže trať i s nimi. U velkých dávek se zobrazí indikátor průběhu. Zpráva pak řekne,
  kolik fotek je na mapě a kolik je bez GPS.
- Fotky **bez GPS** se shromáždí v zásobníku **„Bez GPS"** u okraje mapy.
  Každou přetáhněte na její skutečné místo (nebo kliknutím na řádek v seznamu vpravo
  umístěte předběžný špendlík, který pak posunete).
  **Na telefonu nebo tabletu** na fotku klepněte (na telefonu jsou první v seznamu fotek), posuňte mapu pod kříž a dejte
  **Umístit sem**. Stejně se tam umisťuje místo fotky a znak z lišty nad mapou
  (na telefonu jsou pod tlačítkem **Více**).

Opakovaný import téhož souboru se automaticky přeskočí (kontrola podle obsahu),
takže můžete složku bez obav přetáhnout znovu, aniž by vznikly duplicity.

Soubory, které nejsou JPG ani PNG nebo jsou poškozené, aplikace vypíše jménem i s důvodem;
ostatní naimportuje. iPhone ukládá fotky jako **HEIC** a ten nástroje neumějí otevřít,
viz [Řešení potíží](#6-řešení-potíží).

### 3.3 Rozhodnutí o každé fotce

Klikněte na tečku fotky (nebo na její řádek v seznamu vpravo) a otevře se okno. Na telefonu
je dole přes celou šířku a tlačítko **Zpět na seznam** vás vrátí do seznamu fotek.
Otevřené je vždy jen jedno okno; zavře ho křížek, Esc nebo kliknutí jinam do mapy a změny v něm
jsou už uložené.

| Akce | Význam |
|---|---|
| **Fotka trati** (modrá) | Ponechat jako traťovou (en-route) fotku → listy trati v editoru. |
| **Fotka otočného bodu** (fialová) | Ponechat jako fotku otočného bodu → listy otočných bodů v editoru. |
| **Neutrální** | Nerozhodnuto — do editoru se neposílá. |
| **Odmítnuté** | Vyřadit — do editoru se neposílá. Štítek se uvolní pro jinou fotku a fotka není v odpovědním listu. |
| **Štítek (A, B, …)** | Přiřadit štítek odpovědního listu pro hodnocení. Štítky se přiřazují jen tady, editor je přebírá. Odmítnutá fotka štítek mít nemůže. |

- **Dvojklik** na fotku nebo kliknutí na snímek v okně ukáže fotku v plném rozlišení.
- **Posun špendlíku objektu**: přetáhněte tečku na skutečný objekt, pokud místo
  pořízení neodpovídá poloze hledaného prvku.
- **Porovnání variant**: podržte Ctrl/Cmd a klikněte (nebo Shift+klik pro
  rozsah) na několik fotek téhož bodu a přes **Porovnat** vyberte nejlepší
  vedle sebe. Ostatní se odmítnou. Pokud vítězná fotka nemá štítek a měla ho právě
  jedna z ostatních, převezme ho. Fotka otočného bodu ho nepřevezme, štítek se jen
  uvolní.

### 3.4 Seznam fotek vpravo

Na telefonu na výšku je seznam lišta dole, která říká, kolik je fotek a kolik z nich je bez GPS.
Táhněte ji nahoru nebo na ni klepněte: otevře se do poloviny obrazovky, podruhé skoro celý.
Když z něj otevřete fotku, sám se složí a **Zpět na seznam** ho vrátí tam, kde byl.

Fotky jsou seskupené podle rozhodnutí: **Otočné body – vybrané**,
**Traťové foto – vybrané**, **Neutrální**, **Odmítnuté**, **Bez GPS**. Můžete:

- **Přetáhnout řádek mezi oběma skupinami vybraných** a přeřadit otočný ↔ traťový.
- **Přejmenovat** fotku (tužka) na pracovní název jako `TP1` — vlastní název ji
  doprovází do editoru, aniž by se měnil původní název souboru.
  Na telefonu jsou přejmenování i smazání pod třemi tečkami na řádku a v okně fotky.
- **Smazat** fotku ze soutěže (✕). Pokud ji má Foto editor na listu, zůstane tam i se
  snímkem, ale nemá už štítek z mapy. Pokud jen čeká mezi nezařazenými, zmizí i odtud;
  fotka, kterou jste tam sami odložili z listu, zůstane. Co z toho platí, řekne dotaz
  před smazáním.

### 3.5 Ovládání mapy klávesnicí

Mapa reaguje na stejné klávesy jako Google Earth, ať jste naposledy klikli
kamkoli (přednost má jen psaní do textového pole):

| Klávesa | Akce |
|---------|------|
| **← ↑ ↓ →** | Posun mapy |
| **Shift + ← / →** (nebo **Ctrl + ← / →**) | Otáčení (kompas se otáčí s mapou) |
| **Shift + ↑ / ↓** (nebo **Ctrl + ↑ / ↓**) | Naklonění pohledu |
| **Page Up / Page Down** | Přiblížení / oddálení |
| **+ / −** | Přiblížení / oddálení |
| **N** | Natočit na sever |
| **U** | Pohled kolmo dolů |
| **R** | Obnovit pohled (sever + kolmo dolů) |

Podržením klávesy se pohyb opakuje. Kompas v levém horním rohu také vrátí
mapu na sever, kdykoli je otočená.

### 3.6 Volba, kde začíná List 2 (Rally)

Použijte výběr **„List 2 začíná od"** v horní části seznamu a zvolte otočný bod
trati (TP1, TP2, …):

- **Traťové fotky** se dělí podle **úseku**, ke kterému patří: úseky od daného TP dál
  jdou na **List 2**, úseky před ním na **List 1**. Je to stejný úsek, jaký tiskne
  odpovědní list („od TP 4“), takže fotka blízko zvoleného TP může ještě patřit
  k úseku, který tam končí, a na List 1.
- **Fotky otočných bodů** se dělí podle **názvu**, nikdy podle místa, kde byly
  vyfoceny. `SP`, `tp4`, `TP 4` nebo `TP4 (2).jpg` říká, ke kterému bodu fotka
  patří: body před zvoleným TP jdou na **List 1**, zvolený TP a další na **List 2**.
  Písmena i číslo musí být stejné jako na vaší trati: má-li trať `CP 4`, pojmenujte
  fotku `CP4`.
- Název jako `DSC_0123.JPG` neříká žádný bod. Kolik takových fotek je, napíše zpráva
  pod výběrem a v seznamu jsou pod nadpisem **„Zařadit v editoru“**. Když je
  přejmenujete tužkou, půjdou na správný list; jinak je editor doplní na listy
  popořadě a přesunete je tam sami.
- **Popisky (SP, TP1 … FP) se tisknou podle pořadí fotek, ne podle názvu.** Fotku, která
  na list přijde později, zařadí editor na místo bodu, který říká její název (`TP4`, `FP`).
  Když název žádný bod neříká nebo jste si fotky přerovnali jinak, než vede trať, přidá ji
  na konec a před PDF se zeptá. Pořadí fotek otočných bodů v editoru vždy zkontrolujte
  a přetáhněte je do pořadí trati.
- Když by se fotka vytiskla s jiným popiskem, než říká její název (`TP4` jako TP5), editor
  ji před PDF vypíše. Stane se to, když má jeden bod dvě fotky, některému bodu fotka chybí
  nebo jsou fotky přehozené. Bodu bez fotky nechte místo tlačítkem **Vložit „bez fotky“**.
  Fotky, jejichž název bod neříká, takto zkontrolovat nejde.
- Zvolený TP dostane na mapě odznak nůžek a ve skupinách vybraných se objeví
  oddělovač **„List 2"** v místě řezu.
- Volba **„Až bude List 1 plný"** rozdělení zruší: co se na List 1 nevejde, dá editor na List 2.

Otočné body pocházejí z **trati**, takže to funguje, i když žádná z vašich fotek
není fotkou otočného bodu. Soutěže v přesném létání mají jeden list a tento
ovládací prvek nezobrazují.

### 3.7 Tisk mapy a export do Google Earth

Dvě tlačítka v liště promění to, co je na obrazovce, v podklad k rozdání. Na co v liště není
místo, hlavně na telefonu, je pod tlačítkem **Více** na jejím konci:

- **Tisk mapy** uloží celou trať s otočnými body, fotkami a pozemními znaky jako
  obrázek A4 v rozlišení 300 DPI. Nezáleží na tom, kterou část mapy máte zrovna
  zobrazenou, fotka nebo znak daleko od trati ale může být mimo list. Výsledek je
  vždy přesně A4 bez ohledu na nastavené měřítko zobrazení ve Windows. Drobný text
  v pravém dolním rohu uvádí zdroj vytištěné mapy (ESRI, Mapbox) a u tratě podél silnic či
  řek i OpenStreetMap. Mapa Mapy.com se netiskne, místo ní je v tisku mapa ESRI.
  Když má soutěž **list mapy** (3.1, List mapy), tlačítko se nejdřív zeptá, co chcete: celou trať
  na A4 jako dosud, nebo **přesně výřez listu ve skutečném měřítku** jako PDF, s fotkami a
  pozemními znaky. PDF tiskněte na 100 %.
- **Exportovat KML** zapíše trať, pozemní znaky a špendlíky fotek do souboru `.kml`,
  který otevřete v Google Earth. Tlačítko se objeví, jakmile je na mapě trať, fotka
  nebo pozemní znak.

Co je v KML kromě fotek a pozemních znaků, záleží na souboru trati:

| Trať načtená z | Co je v exportovaném KML |
|----------------|--------------------------|
| KML | Váš soubor s vlastními barvami, složkami a poznámkami. Změní se jen název dokumentu na název soutěže. Koridory se nepřidávají. |
| GPX | Nový soubor s tratí, názvy jejích bodů a koridory tak, jak jsou na mapě. Zůstanou v něm, i když ho načtete a znovu exportujete. |
| Nakreslená nebo upravená v aplikaci | Nový soubor s tratí, názvy bodů a koridory. Úseky bez koridoru jsou čárkované a po načtení bez koridoru zůstanou. |
| Bez trati | Jen fotky a pozemní znaky. |

**Starší verze aplikace dá úsekům bez koridoru koridor,** když v ní takové KML načtete, a nic
k tomu nenapíše. Aplikaci na druhém počítači proto nejdřív aktualizujte.

**Exportované KML můžete znovu načíst jako trať.** Start, otočné body, cíl i koridory
vyjdou stejně. Fotky a pozemní znaky z něj se na mapu nenačtou a fotka s názvem `TP1`
se nikdy nepovažuje za otočný bod; aplikace napíše, kolik jich vynechala. Další export
zapíše fotky a pozemní znaky, které jsou v tu chvíli na mapě, a ty dřívější v souboru
nahradí. K předání soutěže i s fotkami proto KML nepoužívejte.

**Obojí nese název každé fotky**, takže na pojmenování fotek záleží. Do mapy se
vždy tiskne ten nejvýstižnější údaj, který fotka má:

| Co má fotka nastaveno | Co se vytiskne u jejího bodu |
|-----------------------|------------------------------|
| Vlastní název (přejmenovaná v seznamu) | `TP1` |
| Vlastní název **a** štítek odpovědního listu | `A - TP1` |
| Jen štítek odpovědního listu | `A` |
| Ani jedno | název souboru z fotoaparátu, např. `DSC_0123.JPG` |

Oštítkovaná fotka vytiskne jen svůj štítek — název souboru z fotoaparátu se
vynechá, protože soutěžící hledá `A` a `A - DSC_0123.JPG` by na papíře jen
ubíral místo. Fotka bez vlastního názvu i bez štítku se pořád tiskne názvem
souboru, takže žádný bod nezůstane bez popisku. Fotky, na kterých vám záleží,
proto před exportem přejmenujte (ikona tužky v seznamu fotek) — jinak bude
výstup jen změtí názvů souborů z fotoaparátu. V **KML** navíc zůstává původní
název souboru v závorce (`A - TP1 (DSC_0123.JPG)`), abyste se od špendlíku
v Google Earth vždy dostali zpět ke konkrétnímu souboru. Odmítnuté fotky se do
obou exportů nedostanou, stejně jako je nevidíte na mapě. Tam, kde leží několik
fotek na stejném místě, se jejich názvy poskládají pod sebe, aby zůstaly
čitelné.

### 3.8 Odeslání do editoru

Klikněte na **Poslat do editoru (N)** — N je počet vybraných fotek. Výběr
(i rozdělení) přejde do Photo Helperu, který se otevře s předvyplněnými listy.
Pokud jsou některé fotky bez GPS stále v zásobníku (neumístěné), panel vás
upozorní, protože fotky ponechané v zásobníku se nepřenášejí.

---

### 3.9 Ultralehké létání (UL) podle řádu LAA ČR

Soutěž ultralehkých letadel se řídí Sportovním řádem UL LAA ČR (čl. 2.8 a 2.10). Na úvodní
stránce zvolte disciplínu **Ultralehké létání (UL)** a pod ní **třídu**: **A**, nebo **B, C**
(třídy B a C mají stejná pravidla; tato volba je předvybraná). Jedna soutěž má jednu třídu.
Letí-li se A i B, založte dvě soutěže; v seznamu, v horní liště i při ukládání do souboru je
poznáte podle označení **UL · A** a **UL · B, C**. Třídu lze změnit i později v záhlaví soutěže
na úvodní stránce. Mění jen to, co aplikace kontroluje, trať ani fotky se jí nezmění.

Co je v soutěži UL jinak než v rally:

- **Body trati** se jmenují **VBT**, **OB 1, OB 2…** a **KBT**, na mapě, v seznamech, v tisku
  mapy i v odpovědním listu. (V anglické verzi zůstává SP, TP, FP. Do souboru KML se body
  ukládají stále jako SP, TP, FP, aby ho přečetly i jiné programy.)
- **Vzdálenosti jsou v kilometrech**, rychlost v km/h.
- **Fotky se číslují** 1 až 20, písmena se nepoužívají. Fotky jdou na dva listy a číslují se
  průběžně.
- **Fotka smí ležet hned za VBT.** Za otočným bodem má být nejdříve 2 km.
- **Okno fotky a znaku** ukazuje, jak daleko je místo od předchozího bodu a od osy trati,
  například *„Vzdálenost od OB 3: 7,42 km · 180 m od osy"*. Fotka i znak k vyhledání smí ležet
  nejvýše 200 m od osy.
- **Nabídka znaků** má dvě skupiny: **Otočné body** (7 písmen, která označují otočný bod)
  a **K vyhledání** (9 symbolů, které posádka hledá na trati).
- **Odpovědní list** má v záhlaví třídu a jednotku (*Vzdálenost (km)*), fotky podle čísel
  a body trati pod českými názvy.

#### Kreslení trati a list mapy

- Délky úseků i celé trati jsou v km, rychlost v km/h (50 až 300).
- V **Pravidlech** zvolte **UL (LAA ČR)**; co se kontroluje, určuje třída soutěže. Vlastní
  limity se zadávají v km. Porušení jsou jen rada: trať lze vždy použít, uložit i vytisknout.
  U dvou úseků, které vedou blízko sebe, tlačítko **Ukázat místo** ukáže, kde.
- **List mapy** má okraj v km, začíná na měřítku 1 : 200 000, se kterým řád počítá, a tiskne
  měřítko v km. Tiskněte na 100 %.

#### Foto editor

- Fotky mají čísla 1 až 20 průběžně přes oba listy; písmena zvolit nejde.
- Fotky otočných bodů jsou popsané VBT, OB1, OB2 … KBT podle pořadí na listu.
- Do názvu Listu 1 napište poslední otočný bod („VBT - OB3") a List 2 se nazve „OB3 - KBT",
  pokud jste mu nedali vlastní název.
- Soubory pojmenované `vbt`, `ob1`, `ob2`, `kbt` přetažené jako složka se seřadí podle trati.
- Před exportem PDF editor vypíše traťové fotky bez kroužku (čl. 2.8.7(a)). Je to připomínka,
  tisknout můžete i tak.

#### Kontrola podle řádu LAA

Na mapě je vpravo nahoře malé tlačítko **Kontrola podle řádu LAA** s číslem: kolik věcí na trati,
fotkách a znacích neodpovídá řádu. Samo se neotvírá a nic nehlásí, většinu toho stavitel trati
vidí na mapě sám. Když ho otevřete, uvidíte seznam, u každého řádku malé číslo článku řádu.
Když řádek vyberete, mapa místo ukáže a otevře okno dané fotky nebo znaku. Jakmile věc opravíte,
řádek zmizí. Kontrola nic nezakazuje: uložit, poslat do editoru i tisknout můžete vždy.

Kontroluje se:

- fotka nebo znak dál než 200 m od osy trati, blíž než 2 km za otočným bodem, před VBT nebo
  za KBT;
- písmeno, které neleží u otočného bodu, a symbol, který u něj leží; písmena Z a N zároveň;
- úsek, kterým se letí dvakrát (dva úseky blíž než 500 m od sebe);
- ve třídě B, C navíc: úsek kratší než 5 km nebo delší než 30 km, trať delší než 125 km, víc
  než 8 otočných bodů, víc než 18 fotek a znaků nebo víc než 8 znaků, dvě fotky či znaky blíž
  než 2 km od sebe a nepravé objekty (dál než 400 m od osy nebo mimo katalog LAA).

**Co aplikace zkontrolovat neumí:** směr a výšku, ze které byl snímek pořízen, ani to, co na
fotce je. Nepozná ani poloměr oblouku v otočném bodě.

#### Soutěž přepnutá z rally na UL

Fotky, které už měly písmena, je mají dál. Nad mapou se jednou nabídne **Přečíslovat fotky na
1, 2, 3…**: fotky dostanou čísla v pořadí písmen (A bude 1, B bude 2…). Je to jeden krok a tlačítko
**Vrátit písmena** ho vezme zpět. Když nabídku zavřete, u této soutěže se už neobjeví; čísla
pak můžete dát ručně v okně každé fotky.

---

## 4. Photo Helper — rozložení, úpravy, export

### 4.1 Listy

Pro rally máte **List 1** a **List 2**, zvlášť pro fotky trati a zvlášť pro otočné body; přesné
létání má jeden, na který se vejde nejvýše 9 fotek otočných bodů (SP, až 7 otočných
bodů a FP). Fotky odeslané z Map Corridors přijdou už rozřazené:

- Traťová vs. otočný bod podle kategorie, kterou jste zvolili.
- List 1 vs. List 2 podle rozdělení, které jste zvolili (nebo výchozí naplnění).
  Fotky otočných bodů, jejichž název neříká bod, se i při rozdělení doplní
  popořadě: zkontrolujte je a přetáhněte na správný list.
- **Na každém listu zkontrolujte pořadí fotek otočných bodů.** Jejich popisky (SP,
  TP1 … FP) se tisknou podle pořadí. Když popisek nesedí s názvem fotky, editor se před
  PDF zeptá.
- Co se nevejde na plný list, čeká mezi **nezařazenými fotkami** nad listy —
  přetáhněte to do libovolného volného místa, nebo použijte tlačítko pod fotkou. Na plném
  listu tlačítko nic nevymění a řekne to; fotku přetáhněte doprostřed té, kterou má nahradit.

Fotky můžete přidat i z počítače: přetáhněte je na list, mezi **nezařazené fotky** nebo kamkoli do
okna, nebo použijte **Načíst fotky**. Na list se dá tolik, kolik se vejde, zbytek zůstane
nezařazený; zpráva řekne, kolik jich kam přišlo. Fotky puštěné mimo listy jdou mezi
**nezařazené**. Soubory, které editor nemůže vzít (nejsou JPG ani PNG, mají přes 20 MB, jsou
prázdné nebo poškozené), zpráva vypíše jménem i s důvodem a ostatní se přidají.

**Rozmístit na listy** u nezařazených fotek doplní volná místa na listech, které jsou zrovna na
obrazovce. Fotky seřadí podle času pořízení; ty, které ho v sobě nemají, dá na konec podle
názvu. Fotky, které už na listech jsou, zůstanou na svých místech. Co se nevejde, zůstane
nezařazené.

Když jsou na mapě fotky, o kterých jste tam ještě nerozhodli, řádek nahoře řekne, kolik jich
je, a tlačítkem **Přejít na mapu** se k nim dostanete. Samy se do editoru nepřenesou.

Rozložení listu, formát fotografií a jejich popisky jsou pod tlačítkem **Nastavení listu**.

Fotky otočných bodů se popisují podle pořadí, takže **poslední fotka na listu se
vždy vytiskne jako FP**. Když se fotky otočných bodů z mapy nevejdou (v přesném
létání víc než 9, v rally víc než 10 na list), upozornění nad listy řekne kolik
a zůstane, dokud ho nezavřete nebo věc nevyřešíte. Sundejte fotku, která na list
nepatří, a čekající přetáhněte na její místo, nebo přebytečné fotce zrušte na mapě
označení otočného bodu.

Také **traťové fotky z mapy**, které nejsou na žádném listu, vypíše upozornění nad listy.
Přetáhněte je z nezařazených na list, nebo je tam smažte, když je tisknout nechcete.
Fotky, které jste z listu odložili sami, upozornění nevypisuje.

Pokud **změníte rozdělení** zpět v Map Corridors a vrátíte se, fotky, kterým se list
změnil, se přesunou na druhý list **i s ořezem a štítkem**. Fotka, kterou jste umístili
ručně, zůstane, kam jste ji dali, dokud se na mapě její list nezmění. Když je druhý list
plný, fotka zůstane na svém místě a upozornění ji vypíše. Když se změnou rozdělení na
listu uvolní místo, doplní se na něj fotka z mapy, která na něj čekala mezi nezařazenými.

**Když mapa na listech něco změní**, zpráva nad nimi to vypíše: fotky, které přibyly,
přesunuly se nebo byly odebrány, a popisky, které se posunuly. Prohlédněte listy a
klikněte na **Zkontrolováno**; PDF na to čeká. Tlačítko začne fungovat až po vteřině,
aby zprávu nepotvrdilo náhodné kliknutí.

**Štítky traťových fotek určuje mapa.** Když tam štítek změníte, prohodíte nebo
odeberete a vrátíte se do editoru, změna se projeví i na fotkách, které už jsou na
listech. Editor štítky načte, když se vrátíte do jeho okna, a znovu těsně před PDF.

- Fotka **z mapy**, která tam štítek nemá, se vytiskne bez štítku, jakmile mapa nějaké
  štítky používá, i když je mají jen body bez fotky.
- Fotka **přidaná v editoru** dostane nejbližší štítek, který na mapě nemá žádná fotka.
  Může to být štítek bodu, který jste na mapu umístili bez fotky, protože to může být
  právě jeho fotka. Pokud jsou na listech i fotky z mapy, kontrola před PDF takovou
  fotku vypíše, abyste ověřili, že je to ta správná.

Přepínač písmen a čísel je v tom případě zamčený. Pokud mapa štítky nepoužívá, nebo na
listech žádná fotka z mapy není, označí se fotky podle pořadí na listech a písmena nebo
čísla si zvolíte sami. Listy otočných bodů mají vždy SP, TP1 … FP.

### 4.2 Úprava fotky

Klikněte na fotku. Otevře se přes celé okno: fotka co největší, vedle ní (na telefonu pod ní)
všechna nastavení. Upravujte **roh štítku, přiblížení, jas, kontrast, ostrost, vyvážení bílé
a kruhové označení**; fotku v okně posunete tažením.

- Hodnotu nastavíte posuvníkem, tlačítky − a +, nebo na číslo klikněte a napište je.
- **Předchozí** a **další** fotka jsou velké šipky u fotky, nebo šipky na klávesnici. Když
  je vybraný posuvník, šipky na klávesnici mění jen jeho hodnotu.
- **Použít na vše** nastaví hodnotu u všech fotek na listech, řekne, u kolika, a nabídne **Zpět**.
- Šipka v kruhu u nastavení vrátí jen toto nastavení, **Obnovit tuto fotku** dole vrátí
  všechny úpravy otevřené fotky.

Štítky (čísla TP / písmena) se vypálí do tisku ve velikosti vyladěné podle disciplíny. Jsou
bílé s tmavým obrysem, aby šly přečíst i na světlé fotce, a na obrazovce vypadají stejně jako
v PDF. Úpravy jsou nedestruktivní a uloží se.

### 4.3 Zástupné místo „Bez fotky"

Pro otočný bod, ke kterému nemáte fotku, klikněte na prázdné pozici na
**Vložit „bez fotky"**. Rezervuje pozici prázdnou označenou buňkou, takže okolní
číslování SP/TP/FP zůstane správné. Zástupná místa se vytisknou jako prázdná
označená buňka a nikdy nebrání exportu.

### 4.4 Ruční přidání nebo odebrání fotek

Pomocí **Přidat fotky** importujete přímo do editoru (duplicity se přeskočí).

**Přetažením** změníte místo fotky na listu, přesunete ji na druhý list nebo mezi
nezařazené:

- pustíte-li ji **doprostřed jiné fotky**, obě se **prohodí**, i mezi dvěma listy,
- pustíte-li ji **na kraj jiné fotky**, vloží se před ni nebo za ni a ostatní se posunou.

Co se stane, je napsané přímo na místě ještě před puštěním. Písmeno, které dala fotce mapa,
jde s fotkou, takže odpovědní list z mapy dál platí.

**Víc fotek najednou** vyberete kliknutím s **Ctrl** (na Macu Cmd), řadu fotek s **Shift**.
Bez klávesnice, třeba na tabletu, klepněte u nezařazených fotek na **Vybrat** a pak na jednotlivé
fotky. Dole se objeví, co s nimi jde udělat: přesunout na List 1 nebo List 2, vrátit mezi
nezařazené, přesunout na listy druhého druhu, **prohodit** (když jsou vybrané dvě) a smazat (jen
nezařazené). Co se nevejde, zůstane na svém místě a vybrané. Vybrané fotky můžete i přetáhnout.
Výběr zrušíte klávesou Esc.

**Křížek na fotce** ji vrátí z listu mezi nezařazené i s úpravami. Smaže ji až **koš** pod
nezařazenou fotkou. **Smazat všechny** v záhlaví nezařazených fotek smaže po jedné otázce všechny
fotky, které tam jsou; fotky na listech zůstanou.

**Zpět** a **Znovu** v horní liště vrátí a zopakují poslední změny listů a nezařazených fotek: přesun,
prohození, odebrání, smazání, zamíchání, rozložení i úpravy fotek. Na klávesnici **Ctrl+Z** a
**Ctrl+Shift+Z** nebo **Ctrl+Y**. Po smazání a hromadných změnách nabídne **Zpět** i zpráva dole. Vracet
se dá, dokud stránku nezavřete, nejvýš 50 kroků. Když mezitím fotky změní mapa, starší kroky
už vrátit nejde.

**Klávesnicí:** tabulátorem přejdete na fotku na listu, šipkami na další, Enter ji otevře a
Delete ji vrátí mezi nezařazené. **Ctrl+mezerník** ji vybere, Shift se šipkou vybere řadu; dokud je
něco vybrané, stačí mezerník a Enter přejde k tlačítkům dole. Tak se dají dvě fotky i prohodit.

Fotka z mapy, kterou odeberete z listu nebo z nezařazených, se sama nevrátí. Řádek pod
nimi říká, které fotky jste odebrali; **Vrátit mezi nezařazené** je vrátí i s úpravami.
Vrátí se i tehdy, když takové fotce na mapě zrušíte výběr a později ji tam vyberete znovu.
Odebrání platí pro ten druh listu, ze kterého jste fotku odebrali: pokud je traťová fotka
na mapě označená jako otočný bod, přejde sama na list otočných bodů, i s úpravami. Stejně
to funguje opačně.

### 4.5 Export PDF

Tlačítko **Vytvořit PDF** vpravo v horní liště nabídne:

- **PDF: vše (3 listy)**: jeden soubor, nejdřív fotky trati, pak otočné body,
- **PDF: fotky trati (2 listy)**,
- **PDF: otočné body (1 list)**.

Když máte fotky jen jednoho druhu, tlačítko rovnou říká, co vytiskne, a nabídku neotvírá. Na
telefonu je na něm jen **PDF**.

Mřížky se vytisknou ve zvoleném rozložení (na výšku / na šířku) s podporou českých znaků. Kolem
každého listu je prázdný okraj 5 mm, aby běžná tiskárna fotky neořízla. Tiskněte ve skutečné
velikosti (100 %).
Když je PDF hotové, editor pod lištou napíše název souboru. Pokud některé fotce chybí
obrazová data, PDF se nevytvoří a hláška tyto fotky vyjmenuje i s tím, jestli jsou mezi fotkami
trati, nebo otočnými body. Poradí je znovu naimportovat, nebo odebrat z listu.

Těsně před exportem editor znovu načte údaje z mapy. Když se tím na listech něco změní, PDF
se zatím nevytvoří: porovnejte vypsané změny s listy, klikněte na **Zkontrolováno** a export
spusťte znovu. PDF počká i na fotky, které jste právě přidali, než se zkontrolují a uloží.

**Jedna kontrola před PDF.** Když by na listech něco chybělo nebo nesedělo, editor to vypíše
najednou v okně **Než vytvoříte PDF**. Zvolte **Doplnit** (nebo **Opravit**) a vrátíte se k
fotkám, nebo **Vytvořit i tak**. U PDF se vším je u každého nálezu napsané, zda patří k fotkám
trati, nebo k otočným bodům, a **Doplnit** přepne na listy, kterých se týká. Vypíše:

- fotky, které zůstaly **nezařazené** a v PDF nebudou,
- prázdná místa na prvním listu, i když druhý už má fotky, které jste přidali sami,
- název listu, ve kterém zůstalo **TPX**.

Tyto tři věci mohou být záměr, proto se na ně po **Vytvořit i tak** znovu nezeptá, dokud se
nezmění. Na rozpory s mapou se ptá před každým PDF.

U **traťových fotek**:

- traťová fotka vybraná na mapě na listech chybí, protože čeká mezi **nezařazenými** nebo leží
  na listu otočných bodů,
- je stejný štítek na více fotkách nebo některá fotka žádný nemá,
- štítek z mapy není v odpovědním listu této disciplíny,
- je na traťovém listu fotka, která je na mapě fotkou otočného bodu, takže pro ni
  odpovědní list nemá vzdálenost,
- by se na fotku přidanou v editoru vytiskl štítek bodu z mapy.

Štítky opravíte v kroku Trať a fotky.

U **fotek otočných bodů**:

- fotka označená na mapě jako otočný bod na listu chybí, protože ještě čeká mezi
  **nezařazenými** nebo leží na traťovém listu,
- fotka na listu už na mapě otočný bod není nebo tam není vybraná,
- fotka by se vytiskla s jiným popiskem, než říká její název.

Když se mapu načíst nepodaří, PDF se přesto vytvoří podle toho, co editor načetl
naposledy. Upozornění pak řekne, co máte zkontrolovat.

---

## 5. Data a ukládání

- Vše se ukládá lokálně do **OPFS** (Origin Private File System) prohlížeče /
  Electronu, zvlášť pro každou soutěž — fotky, trať, rozhodnutí, štítky i
  rozdělení přečkají restart.
- Když se fotku nebo změnu **nepodaří uložit** (třeba je plný disk), zůstane na
  obrazovce a červené hlášení vypíše dotčené fotky. Uvolněte místo a klikněte na
  **Opakovat**; pokud stránku zavřete dřív, přijdete o ně. Při odchodu do menu nebo
  do rozmístění fotek se editor nejdřív zeptá.
- Oba nástroje si předávají data jediným souborem `map-picks.json` na soutěž
  (jednosměrně, Map Corridors → Photo Helper). **Zrušení výběru** fotky v
  Map Corridors ji při dalším synchronizování odebere z nezařazených. Fotka, která už je
  na listu nebo jste ji z něj odložili mezi nezařazené, tam zůstane.
- **Více karet prohlížeče:** mapu můžete mít na jedné kartě a editor na druhé. Stejný
  nástroj se stejnou soutěží jde používat jen na jedné, aby si karty nepřepisovaly
  změny. Druhá karta to oznámí a tlačítko **Pokračovat zde** soutěž převezme: první
  karta nejdřív uloží rozdělanou práci a pak už nic neukládá.
- **Aplikace pro Windows** běží jen jednou. Když ji spustíte znovu, ukáže se okno, které
  už máte otevřené.
- Není potřeba žádný server, účet ani internet (kromě mapových podkladů). Data pro kreslení
  podél silnic a řek a letecké prostory jsou součástí aplikace pro Windows; web si stahuje
  jen část kolem trati.

### 5.1 Soutěž v jednom souboru

Celá soutěž (trať, fotky, listy i nastavení) jde uložit do jednoho souboru ZIP. Hodí se
jako záloha, pro kolegu nebo pro přechod na jiný počítač. Soubor z webu otevřete ve
Windows a naopak.

**Uložení:** na úvodní stránce **Uložit do souboru** u kterékoli soutěže, v mapě a editoru
nabídka se třemi tečkami vpravo nahoře → **Uložit soutěž do souboru**. Aplikace soubor
připraví, upozorní na fotky, které v něm nebudou, a po kliknutí na **Uložit soubor** se zeptá na místo.

- **Soubor obsahuje řešení** (polohy fotek a odpovědní list). Nedávejte ho posádkám.
- V Chrome a Edge aplikace pozná, že je soubor zapsaný. Firefox a Safari ho stáhnou jako
  každý jiný soubor a aplikaci neřeknou, jestli se to povedlo. Počkejte, až prohlížeč ukáže
  stažení jako dokončené, a dřív soutěž nemažte. Na stahování nečeká ani jiná karta, která
  soutěž převezme, ani mazání.
- Safari na Macu může ZIP po stažení sám rozbalit. Složku stačí znovu zabalit.

**Otevření:** na úvodní stránce **Otevřít ze souboru**, nebo soubor na stránku přetáhněte.

- Soutěž přibude k ostatním a otevře se. Žádná jiná se nesmaže ani nepřepíše; když už
  existuje soutěž se stejným názvem, dostane nová dovětek „(2)“.
- **Na webu** najdete předchozí soutěž dole pod **Starší soutěže**. Zabírá místo, dokud ji tam
  nesmažete.
- Když v souboru chybí fotky, aplikace je vypíše a vy rozhodnete, jestli ho otevřít bez nich.
- Otevírání můžete zrušit, uložené soutěže zůstanou beze změny.
- Soubor s nakreslenou nebo rozkreslenou tratí starší verze aplikace neotevře a požádá o
  aktualizaci. Soutěž s tratí ze souboru, u které jste jen nastavili **Pravidla**, otevře, ale
  pravidla vynechá a nic k tomu nenapíše. Nastavte je tam znovu.

Na webu nabídne uložení do souboru i **Začít novou soutěž**. Prohlížeč může svoje data
časem smazat, soubor vám zůstane.

---

## 6. Řešení potíží

| Příznak | Řešení |
|---|---|
| *„Windows protected your PC"* při spuštění | Klikněte na **More info → Run anyway** (aplikace záměrně není podepsaná). |
| „Seznam soutěží byl poškozený“ | Aplikace seznam sestavila znovu z uložených soutěží; fotky ani tratě se nezměnily. Pokud upozornění jmenuje některé soutěže, zkontrolujte před otevřením jejich disciplínu (Rally / Přesné létání). |
| „Seznam soutěží se nepodařilo načíst“ | Nic se nezměnilo. Stiskněte **Zkusit znovu**; pokud to nepomůže, restartujte aplikaci. |
| „Uložená data mapy jsou poškozená“ | Nic se nezměnilo. Stiskněte **Zkusit znovu**. Pokud to nepomůže, volba **Začít s prázdnou mapou** uloží poškozený soubor jako kopii vedle nového, trať a umístění fotek ale budete muset zadat znovu. |
| „Data soutěže se nepodařilo načíst“ | Nic se nezměnilo. Zkontrolujte volné místo na disku a stiskněte **Zkusit znovu**. |
| „Poslední změny se nepodařilo uložit“ | Změny jsou jen v otevřeném okně, proto ho nezavírejte. Uvolněte místo na disku a stiskněte **Uložit znovu**. |
| „Tohle není uložená soutěž“ | Vyberte ZIP, který vznikl tlačítkem **Uložit do souboru**. Trať (KML, GPX) a fotky se nahrávají v kroku Trať a fotky. |
| „Soubor je poškozený“ při otevírání soutěže | Nestáhl nebo nezkopíroval se celý. Zkopírujte ho znovu z původního místa. |
| „Soubor je z novější verze aplikace“ | Ve Windows nainstalujte novou verzi, na webu načtěte stránku znovu. |
| „Pro soutěž není dost místa“ | Uvolněte místo na disku. Na webu musí být chvíli místo pro starou i novou soutěž: starou případně uložte do souboru, smažte ji a otevřete soubor znovu. |
| Soutěž nejde uložit do souboru, protože se nepodařilo uložit poslední změny | Soubor by je neobsahoval, proto nevznikl. Uvolněte místo na disku a stiskněte **Zkusit znovu**. |
| „Soutěž už máte otevřenou na jiné kartě“ | Stiskněte **Pokračovat zde**, nebo se vraťte na druhou kartu. Když ji zavřete, soutěž se za pár sekund otevře sama. |
| „Druhá karta neodpovídá“ | Přepněte se na druhou kartu, tím se probudí. Když stisknete **Pokračovat bez čekání**, změny, které neuložila, se ztratí. |
| „Druhá karta ještě ukládá“ | Počkejte. Druhá karta dokončuje import fotek nebo ukládá soutěž do souboru; může v ní být i otevřené okno, ve kterém se vybírá místo pro soubor. Když stisknete **Pokračovat bez čekání**, neuložené změny se ztratí a soubor nebude hotový. |
| „Ukládání soutěže do souboru se nedokončilo“ | Soutěž převzala jiná karta dřív, než byl soubor hotový. Uložte ji do souboru znovu, ten původní může chybět nebo mít starý obsah. Pokud jste soutěž mezitím smazali bez čekání, soubor nejde použít. |
| „Soutěž se na jiné kartě ještě ukládá“ při mazání | Zatím se nic nesmazalo. Počkejte, až druhá karta uloží fotky nebo soubor; může v ní být i otevřené okno, ve kterém se vybírá místo pro soubor. Soutěž se pak smaže sama. **Zrušit** ji nechá být a na ostatních kartách můžete pokračovat. Když stisknete **Smazat bez čekání**, soubor nebude hotový a soutěž bude pryč. |
| „Na druhé kartě se nepodařilo uložit všechny změny“ | Soutěž zůstala na druhé kartě a nic se neztratilo. Přepněte se na ni, uložte změny a zkuste to znovu. |
| KML exportované ve starší verzi nemá start (SP) nebo koridory | Verze 2.1 až 2.31 přepsaly název startu názvem soutěže. Načtěte původní soubor trati a exportujte ho znovu, nebo bod v Google Earth přejmenujte zpět na `SP`. Soubory z verzí před 2.1 můžete načíst tak, jak jsou; aplikace jen upozorní na bod s neznámým názvem (`corridors_export`). |
| Po exportu se ukáže „Původní soubor trati se nepodařilo přečíst“ | Exportované KML obsahuje celou trať, ale ne barvy, složky a poznámky z vašeho souboru. Pokud je chcete zachovat, načtěte původní soubor trati znovu a export zopakujte. |
| „Soubor … je poškozený nebo to není platný soubor KML/GPX“ | Dosavadní trať se nezměnila. Vyexportujte trať znovu z programu, ve kterém vznikla. |
| „Aplikace byla mezitím aktualizována“ při kreslení | Stiskněte **Uložit a načíst znovu**. Trať zůstane, jak je, a stránka počká i na fotky, které se právě importují; do té doby můžete kreslit rovné úseky. |
| „Mapová data se nenačetla“ při kreslení | Zkontrolujte připojení a stiskněte **Zkusit znovu**, nebo nechte úsek rovně. |
| „Vybraná mapa se teď nedá načíst“ | Vidíte náhradní mapu ESRI a můžete pracovat dál. Vaše volba mapy zůstává uložená. |
| Místo **Použít trať** se ukáže „Než trať použijete“ | Pod nadpisem je, co chybí: další bod, nebo úsek, kterému se nenašla cesta. U něj vyberte jinou cestu, nebo **Nechat rovně**. |
| Mapový podklad je prázdný | Zkontrolujte připojení k internetu. Až se vrátí, mapa se načte sama, nebo stiskněte **Zkusit znovu**. Mapy ESRI nic dalšího nepotřebují. Pokud máte nastavený **Mapbox token**, může být chybný nebo prošlý a pak se nevykreslí ani mapa ESRI: otevřete **Nastavení → Mapbox Token**, vložte platný token nebo pole vymažte, uložte a nad mapou stiskněte **Načíst znovu**. |
| „Mapu se nepodařilo vytisknout: grafická karta kreslení nestihla“ | Soubor se neuložil, protože by byl prázdný. Zavřete ostatní náročné programy a vytiskněte mapu znovu. |
| „Formát HEIC z iPhonu“ | HEIC nástroje neumějí otevřít. V iPhonu nastavte **Nastavení › Fotoaparát › Formáty › Nejkompatibilnější**, nové fotky pak budou JPG. Fotky, které už máte, vyexportujte jako JPG a přidejte znovu. |
| Fotka bez GPS nedorazila do editoru | Je stále v **zásobníku Bez GPS** — přetáhněte ji na mapu (na telefonu na ni klepněte) a odešlete znovu. |
| Fotka, o které víte, že má GPS, skončila v **Bez GPS** | Nejčastěji jde o *kopii* originálu (z messengeru nebo z exportu) — té se cestou GPS odstraní a naimportuje se jako samostatná fotka. Porovnejte název souboru s tím na mapě. Pokud import místo toho hlásil *„nepodařilo se otevřít"*, soubor v tu chvíli nešel přečíst (byl přesunutý, nebo na kartě či síťovém disku, který vypadl) — vraťte ho na místo a naimportujte znovu. |
| Vytisknutá mapa ukazuje jen názvy souborů z fotoaparátu | Nic není přejmenované ani oštítkované. Přejmenujte fotky v seznamu (ikona tužky), nebo jim nastavte štítky odpovědního listu — obojí název souboru na tisku nahradí. Viz [3.7](#37-tisk-mapy-a-export-do-google-earth). |
| Mapa hlásí fotky otočných bodů k zařazení ve Foto editoru | Z jejich názvu není poznat, ke kterému bodu patří. Přejmenujte je v seznamu (například `TP4`), nebo je v editoru přetáhněte na správný list. V obou případech zkontrolujte v editoru pořadí na listu: popisky se přidělují podle pořadí. Viz [3.6](#36-volba-kde-začíná-list-2-rally). |
| Chybí výběr „List 2 začíná od" | Jste v **přesném létání** (jeden list), nebo **trať nemá načtené otočné body**. |
| Dorazilo méně fotek, než jste čekali | Zkontrolujte upozornění na fotky bez GPS; přenášejí se jen **vybrané** fotky. |
| *„Seznam soutěží … drží ho jiná karta s touto aplikací“* (na webu) | Zavřete ostatní karty s aplikací a stiskněte **Zkusit znovu**. Pokud to nepomůže, restartujte prohlížeč. Nic se nesmaže. |
| *„Prohlížeč této stránce neotevřel úložiště“* (na webu) | Uložená data zůstala beze změny. Nejčastěji jde o anonymní okno nebo panel: otevřete stránku v běžném. Pokud už v běžném jste, restartujte prohlížeč a v jeho nastavení zkontrolujte, že má web povoleno ukládat data. |
| *„Je potřeba iOS nebo iPadOS 26“* | Starší iPhone a iPad neumí soutěže uložit v žádném prohlížeči. Aktualizujte systém v **Nastavení › Obecné › Aktualizace softwaru**, nebo použijte počítač. |
| *„Tento prohlížeč neumí ukládat soutěže“* | Použijte Chrome nebo Edge od verze 111, Firefox od verze 114 nebo Safari od verze 26. Na Windows můžete použít i aplikaci pro Windows. |
| Místo editoru se ukáže *„Soutěž nenalezena"* nebo *„Soutěž se nepodařilo načíst"* | Klikněte na **Opakovat**. Když to nepomůže, klikněte vlevo v horní liště na soutěž a otevřete ji z úvodní stránky. Nic se nesmaže ani nenahradí prázdnou soutěží. |
| Upozornění, že je na listu víc fotek, než se na něj vejde | Starší verze dovolila list přeplnit. Vracejte fotky mezi **nezařazené**, dokud jich nezbude tolik, kolik upozornění uvádí (10, u otočných bodů v přesném létání 9); do té doby je export PDF zablokovaný, aby žádná fotka nechyběla. |
| *„Fotky z druhého listu jsme vrátili mezi nezařazené“* | Přesné létání má jen jeden list a fotky na druhém nebyly vidět ani se netiskly. Teď jsou mezi **nezařazenými** i s úpravami; ty, které na list patří, na něj přetáhněte. |
| *„Na list otočných bodů se vejde nejvýše 9 fotek…“* (v rally 10), nebo v okně *„Než vytvoříte PDF“* věta *„Na listu chybí fotky z mapy“* | Na mapě je jako otočný bod označených víc fotek, než se vejde na list, a poslední fotka na listu by se vytiskla jako FP. Fotky vyměňte, nebo přebytečným zrušte na mapě označení otočného bodu a vraťte se do editoru. Dotaz přijde i tehdy, když fotka otočného bodu leží na traťovém listu: vyberte ji (Ctrl a klik) a dole zvolte **Otočné body**. |
| *„Na listech chybí traťové fotky z mapy“* v okně *„Než vytvoříte PDF“* | Některé fotky vybrané na mapě jako traťové nejsou na žádném traťovém listu, nejčastěji proto, že se na něj nevešly. Dotaz říká, kde jsou. Přetáhněte je na list, nebo mezi nezařazenými smažte ty, které tisknout nechcete. |
| *„Fotky na listech se změnily podle mapy“* a PDF se nevytvoří | Na mapě se mezitím něco změnilo. Porovnejte vypsané změny s listy, klikněte na **Zkontrolováno** a export spusťte znovu. |
| *„PDF se zatím nevytvořilo: fotky na listech se mezitím změnily“* | Listy se změnily, zatímco se PDF připravovalo, třeba na ně přibyly fotky, které jste přidali. Zkontrolujte je a export spusťte znovu. |
| Fotka vybraná na mapě v editoru chybí | Možná jste ji tam odebrali. Podívejte se pod **nezařazené fotky** na řádek s odebranými fotkami a klikněte na **Vrátit mezi nezařazené**. |
| Export PDF hlásí chybějící snímky | Znovu naimportujte dotčené fotky v editoru, nebo odeberte tyto buňky, a exportujte znovu. |

---

## 7. Slovníček

- **SP / TP / FP** — Start Point / Turning Point (otočný bod) / Finish Point trati.
- **VBT / OB / KBT** — výchozí bod trati / otočný bod / konečný bod trati: totéž v soutěži UL.
- **Osa trati** — čára úseku mezi dvěma body; od ní se v soutěži UL měří, jak daleko leží fotka.
- **Koridor** — pás podél úseku, ve kterém se hledají fotky.
- **Traťová fotka** — fotka na trati (mezi otočnými body).
- **Fotka otočného bodu** — fotka otočného bodu.
- **List 1 / List 2** — dvě stránky odpovědního listu (rally).
- **Rozdělení (řez)** — otočný bod trati, kde končí List 1 a začíná List 2.
- **Nezařazené fotky** — fotky v editoru, které nejsou na žádném listu a nevytisknou se.
- **Zástupné místo** — rezervovaná pozice „bez fotky" pro chybějící otočný bod.
