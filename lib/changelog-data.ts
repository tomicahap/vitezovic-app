export interface ChangelogEntry {
  version: string
  dateLabel: string
  title: string
  badge: string
  isLatest?: boolean
  changes: {
    type: "novo" | "poboljsanje" | "ispravak"
    text: string
  }[]
}

export const CHANGELOG_DATA: ChangelogEntry[] = [
  {
    version: "v24.12.2026",
    dateLabel: "24/12/2026",
    title: "Karta rodoslovnih istraživanja — padajući izbornik država, standardizacija upisa, kontrola jednog mjesta i automatsko lociranje na karti (shema karta.db v3)",
    badge: "Najnovije izdanje",
    isLatest: true,
    changes: [
      {
        type: "novo",
        text: "Padajući izbornik država za sve obrasce Karte (components/karta/karta-country-select.tsx, lib/karta/normalize.ts): ručni unos države zamijenjen je ujednačenim dropdown izbornikom s grupiranim popisom najčešćih država (Hrvatska, BiH, Slovenija, Srbija, Crna Gora, Austrija, Mađarska, Italija, Njemačka, Češka, Slovačka) i ostalih europskih i svjetskih država na hrvatskom jeziku (uz mapiranje uobičajenih skraćenica poput „hr”, „bih”, „sad”, „croatia”)."
      },
      {
        type: "poboljsanje",
        text: "Automatska standardizacija i ispravljanje svih upisa (lib/karta/normalize.ts, lib/karta/import-parser.ts, lib/karta/db.ts shema v3): imena i prezimena istraživača, države, mjesta, župe i prezimena automatski se ujednačavaju na klijentu (pri izlazu iz polja i prije slanja), na svim API rutama i pri skupnom uvozu (hrvatski pravopis malih/velikih slova, prijedlozi i kratice poput „Biograd na Moru”, „Ivanić-Grad”, „Sv. Anastazije”, „BDM od sv. Krunice”, čišćenje razmaka oko zareza i zagrada). Dodana je jednokratna idempotentna migracija karta.db v3 za usklađivanje postojećih zapisa."
      },
      {
        type: "novo",
        text: "Stroža kontrola unosa jednog mjesta po zapisu (validateSinglePlaceName u lib/karta/normalize.ts, UI obrasci i API rute): sustav prepoznaje pokušaj unosa više mjesta u jedno polje (zarez, točka-zarez, kosa crta, „&”, „+”, novi red, razmaknuta crtica, veznici „i/ili/te” izvan parova svetaca poput „Sveti Filip i Jakov” te opisne fraze poput „okolica”, „više mjesta”, „itd.”), prikazuje jasnu poruku da se za svako mjesto unosi zaseban unos uz brzi gumb „Dodaj još jedno mjesto” i blokira neispravan unos na klijentu i poslužitelju."
      },
      {
        type: "poboljsanje",
        text: "Automatsko pronalaženje upisanog mjesta na karti (components/karta/mini-pin-picker-map.tsx, app/api/karta/geocode/route.ts): nakon upisa mjesta i odabira države u svim obrascima (samoupis, samoposlužna izmjena, ručni unos i uređivanje upisa), karta s kratkom odgodom (650 ms) automatski geokodira lokaciju, postavlja pin i centrira prikaz (bez prepisivanja već postojećih pinova kod otvaranja uređivanja), uz mogućnost ručnog pomicanja pina i podignut rate-limit na 45 upita/min."
      }
    ]
  },
  {
    version: "v23.12.2026",
    dateLabel: "23/12/2026",
    title: "Novi modul „Karta rodoslovnih istraživanja” (odvojena baza karta.db, javna karta, samoupis, dvostupanjski kontakt i skupni uvoz)",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Potpuno odvojena SQLite baza karta.db (lib/karta/db.ts, lib/db-path.ts, scripts/migrate-karta.mjs, scripts/seed-karta.mjs, scripts/geocode-karta.mjs): 11 tablica modula (map_counters, map_researchers, map_research_entries, map_entry_surnames, map_submissions, map_contact_requests, map_action_tokens, map_layers, map_import_batches, map_import_errors, map_geocode_cache), WAL mod i trajna Docker pohrana pod /var/data/prv_data/karta/. Idempotentni seed uvozi 141 istraživača (IR-0001–IR-0141), 450 upisa, 111 s KMZ koordinatama, 2.764 prezimenska tokena, 8 FamilySearch GeoJSON slojeva (1.337 poveznica) i 9 PNG ikona uz ir_sequence = 141."
      },
      {
        type: "novo",
        text: "Javna interaktivna karta (/karta, podržava ?ir=IR-xxxx — components/karta/public-karta-client.tsx, components/karta/leaflet-map-canvas.tsx, lib/karta/public-dto.ts): Leaflet + OpenStreetMap (prekidač na CartoDB Positron), marker clustering, 9 slojeva (zadano uključen glavni sloj + 8 FamilySearch slojeva s generičkim stavkama bez pina), fokus i zatamnjivanje ostalih markera za odabrani IR-, filteri bez hrvatskih dijakritika (sikic -> Šikić), prekidač Karta/Tablica i javna statistika bez izlaganja osobnih podataka."
      },
      {
        type: "novo",
        text: "Javni samoupis (/karta/prijava), samoposlužna izmjena (/karta/izmjena i /karta/izmjena/[token] uz anti-enumeration) i dvostupanjski zahtjev za kontakt (/karta/zahtjev/[token]): GET nikad ne mijenja status (otpornost na e-mail skenere), tokeni se pohranjuju isključivo kao SHA-256 hash, ugrađen honeypot, rate-limit, opcionalna Cloudflare Turnstile provjera i 11 službenih HRD e-mail predložaka (lib/karta/emails.ts)."
      },
      {
        type: "novo",
        text: "Administracijsko sučelje (/admin/karta, /admin/karta/unos, /admin/karta/uvoz) zaštićeno ovlašću can_manage_karta (lib/inquiry-permissions.ts, lib/module-auth-server.ts, components/protected-route.tsx): obrada novih prijava (atomska dodjela IR-0142+), diff izmjene (prije -> poslije), evidencija i ručni unos zahtjeva za kontakt, filter NEEDS_REVIEW, ručno pomicanje pina, skupni uvoz (.xlsx/.xls/.csv do 10 MB) s dry-run pretpregledom, strategijama SKIP/UPDATE/IMPORT_REVIEW, rollbackom batcha, osvježavanjem KMZ/KML/GeoJSON slojeva, pozadinskim Nominatim geokodiranjem i izvozom."
      },
      {
        type: "ispravak",
        text: "Popravljeno osvježavanje referentnih slojeva iz KMZ/KML/GeoJSON datoteka (lib/karta/kmz-parser.ts, app/api/admin/karta/layers/route.ts, components/karta/admin-karta-import.tsx): ispravljena je MIME validacija za application/vnd.google-earth.kmz, dodana je opcija „Svi slojevi automatski (cjeloviti KMZ/KML iz Google My Maps)” koja odjednom prepoznaje i osvježava svih 8 FamilySearch slojeva (uz automatsko čuvanje 4 generičke stavke bez pina i ekstrakciju ikona icon-1..icon-9.png), pametni odabir pojedinačnog foldera iz cjelovitog KMZ-a, automatska inicijalizacija tablice map_layers te jasan prikaz rezultata/greške u sučelju."
      },
      {
        type: "novo",
        text: "Potpuni popis istraživača sa svim dostupnim podacima za administratora i sve korisnike s ovlašću can_manage_karta (app/api/admin/karta/researchers/route.ts, components/karta/admin-karta-dashboard.tsx): kartica „Istraživači i upisi” sada kao zadani prikaz otvara pretraživi popis svih istraživača (IR- oznaka s linkom na kartu, ime i prezime, e-mail, telefon, dopuštenje dijeljenja telefona, godina početka, datum upisa, GDPR privola, broj mjesta/pinova/NEEDS_REVIEW, države, status i interna napomena) te detaljni modalni prozor za pregled/uređivanje svih polja, pripadajućih upisa mjesta i povijesti zahtjeva za kontakt."
      },
      {
        type: "novo",
        text: "Dodana i proširena javna međustranica /treelab (app/treelab/page.tsx, components/treelab/copy-link-button.tsx, components/treelab/screenshot-gallery.tsx, public/treelab/*.png, components/auth-gate.tsx) s detaljnim hrvatskim objašnjenjem vanjskog alata TreeLab (https://treelab.jernealogy.com/), prikazom 4 glavne skupine značajki, uputom u 3 koraka, galerijom od 4 stvarne snimke zaslona s uvećanjem (lightbox), SEO/Open Graph metapodacima (uklj. og:image) i gumbom za kopiranje poveznice."
      },
      {
        type: "novo",
        text: "Karta rodoslovnih istraživanja — oznaka preminulih istraživača i geokodiranje / ručni pin slojeva (lib/karta/db.ts shema v2, lib/karta/layer-features.ts, lib/karta/layer-geocode-job.ts, app/api/admin/karta/layers/[slug]/features/route.ts, app/api/admin/karta/layers/geocode-job/route.ts, components/karta/admin-karta-layers-panel.tsx): u administraciji je moguće označiti istraživača kao preminulog (†) uz privatnu napomenu i filter, čime se na javnoj karti skriva gumb „Zatraži kontakt” te se trajno blokiraju zahtjevi za kontakt, podsjetnici i slanje linkova za samoposlužnu izmjenu. Referentni slojevi dobili su pozadinsko Nominatim geokodiranje (max 1 req/s + trajni cache, preskače generičke stavke bez pina) i interaktivno ručno označavanje mjesta (Pin Picker) s izravnim spremanjem u GeoJSON."
      },
      {
        type: "novo",
        text: "Novi modul „Rodoslovni indeks” (/indeks i /admin/indeks — lib/indeks/service.ts, lib/indeks/emails.ts, app/api/indeks/*, app/api/admin/indeks/*, shema app.db v47 indeks_submissions): javna stranica s objašnjenjem Hrvatskog rodoslovnog indeksa (https://indeks.rodoslovlje.hr/) i obrascem za dostavu GEDCOM (.ged/.gedcom), ZIP, RAR, 7z i ostalih datoteka do 25 MB (ili poveznice za veće datoteke) bez automatske daljnje obrade. Prijave stižu na e-mail društva (uz privitak do 15 MB i automatsku potvrdu pošiljatelju) i spremaju se u administracijsku evidenciju zaštićenu ovlašću indeks (uz sigurno preuzimanje, zaštitu /api/uploads/indeks_*, ponovno/testno slanje, Smeće, Backup/Dry-Run, Brojač prostora i automatsku uključenost u /metrics)."
      },
      {
        type: "novo",
        text: "Potpuno odvojena SQLite baza za metriku i statistiku posjeta analytics.db (lib/analytics/db.ts, lib/analytics/registry.ts, lib/analytics/client.ts, lib/analytics/domain-stats.ts, lib/analytics/query.ts, app/api/analytics/track/route.ts, components/analytics/global-analytics-tracker.tsx) i jedinstvena stranica /metrics (components/metrics/metrics-dashboard.tsx, components/metrics/metrics-charts.tsx, app/api/metrics/route.ts, app/api/metrics/export/route.ts): evidentira posjete, sesije, jedinstvene posjetitelje (salted SHA-256 hash bez spremanja sirovih IP adresa), dnevne i mjesečne serije, uređaje/preglednike/OS/referrere, najposjećenije stranice, događaje i stvarnu domensku statistiku za Digitalnu knjižnicu i Kartu rodoslovnih istraživanja, uz izvoz u Excel (.xlsx) i CSV te novo obvezno pravilo u AGENTS.md (Sekcija 11) za automatsko uključivanje budućih projekata putem jednog unosa u registar."
      },
      {
        type: "novo",
        text: "TreeLab u navigaciji i metrici posjeta (components/app-sidebar.tsx, components/desktop-header-nav.tsx, components/global-quick-search.tsx, components/karta/public-karta-client.tsx, components/indeks/public-indeks-client.tsx, components/treelab/outbound-link.tsx, lib/analytics/registry.ts, lib/analytics/domain-stats.ts, lib/analytics/query.ts, components/metrics/metrics-dashboard.tsx): poveznica na /treelab dodana je uz Kartu i Indeks u svim navigacijama i javnim zaglavljima; stranica /treelab registrirana je u jedinstvenoj metrici (/metrics) s automatskim brojanjem posjeta/jedinstvenih posjetitelja i odlaznih klikova na https://treelab.jernealogy.com/ uz stopu prelaska (CTR %)."
      },
      {
        type: "ispravak",
        text: "Sigurnosno zatvaranje neovlaštenog okidača neželjenih [TEST] podsjetnika za članarinu (app/api/admin/settings/test-email/route.ts, components/settings-content.tsx, app/api/admin/notifications/payment-reminders/route.ts, missing-data/route.ts, birthday/route.ts, compose/route.ts): GET /api/admin/settings/test-email bio je javno dostupan bez prijave i automatski je slao pravi e-mail s predmetom [TEST] Podsjetnik o uplati članarine pri svakom GET pozivu; sada je GET strogo read-only pregled predloška (401/403 bez admin sesije), slanje testnih predložaka prebačeno je na zaštićeni POST, sve 4 rute obavijesti dobile su strogu poslužiteljsku provjeru sesije i ovlasti, a svako testno slanje evidentira se u activity_logs s IP adresom."
      },
      {
        type: "ispravak",
        text: "Ispravak statusa NEEDS_REVIEW na istraživačima i upisima Karte (app/api/admin/karta/researchers/route.ts, app/api/admin/karta/entries/route.ts, app/api/admin/karta/submissions/[id]/route.ts, lib/karta/import-parser.ts, components/karta/admin-karta-dashboard.tsx): razlog oznake NEEDS_REVIEW sada je jasno prikazan u tablici i na vrhu modala istraživača (odvojen od statusa pojedinačnih mjesta), otvoreni modal istraživača automatski se osvježava nakon spremanja ili brisanja upisa mjesta, postavljanje/pomicanje pina i odobrenje samoposlužnih izmjena automatski skidaju NEEDS_REVIEW u ACTIVE, uvoz više ne označava novog istraživača kao NEEDS_REVIEW zbog upozorenja na prvom mjestu, KPI kartice postale su klikabilni filteri te su dodani 1-klik gumbi „Provjereno” i skupna akcija za označavanje provjerenih istraživača kao ACTIVE."
      },
      {
        type: "novo",
        text: "Filter za isključivanje ispisanih/odjavljenih članova i stroga zabrana slanja preminulima (components/payment-reminder-dialog.tsx, components/missing-data-email-dialog.tsx, app/api/admin/notifications/payment-reminders/route.ts, missing-data/route.ts, birthday/route.ts): u Podsjetnicima za članarinu i Dopuni podataka dodan je zadano uključen prekidač „Isključi ispisane / odjavljene članove” s prikazom broja isključenih te tvrda poslužiteljska blokada slanja preminulima (deceased) i članovima s oznakom Ne kontaktirati."
      },
      {
        type: "poboljsanje",
        text: "Potpuna integracija s ostatkom Rodoslovca (lib/backup.ts, components/backup-simulation-dialog.tsx, lib/database.ts, app/api/admin/backup/route.ts, lib/storage-stats.ts, lib/trash.ts, lib/mail.ts): backup i Dry-Run simulacija sada obuhvaćaju svih 7 odvojenih baza (manifest v1.7) uključujući karta.db (uz karta_assets/) i analytics.db, dodana je podrška u Smeću, pravima pristupa (metrics) i Brojaču prostora te SMTP fallback preko .env varijabli i sigurni dev konzolni log."
      }
    ]
  },
  {
    version: "v15.12.2026",
    dateLabel: "15/12/2026",
    title: "Potpuno odvojene baze Fizičke i Digitalne knjižnice, posebna prava pristupa i automatska sinkronizacija (shema v46)",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Potpuno odvojene SQLite baze za Fizičku i Digitalnu knjižnicu (lib/physical-library-db.ts, lib/digital-library-db.ts, lib/library-migration.ts, lib/database.ts shema v46, lib/db-path.ts): sve tablice knjižnica izdvojene su iz glavne baze app.db u physical_library.db (physical_books, physical_journals, external_libraries, library_contact_logs) i digital_library.db (digital_books, digital_book_pages, digital_book_pages_fts s punim FTS5 indeksom, digital_library_search_history, digital_library_presence, digital_library_settings). Automatska jednokratna migracija prenosi postojeće podatke bez gubitka."
      },
      {
        type: "novo",
        text: "Zasebna prava pristupa za Digitalnu knjižnicu po članu (lib/inquiry-permissions.ts, lib/module-auth-server.ts, components/access-rights-editor.tsx, components/settings-access-tab.tsx, app/members/[id]/page.tsx): dodan je samostalni modul „Digitalna knjižnica” (pregled/uređivanje) odvojen od modula „Fizička knjižnica”, dostupan kroz Postavke -> Prava pristupa i Karton člana kako bi bilo koji član (i izvan tijela društva) mogao pregledavati ili uređivati Digitalnu knjižnicu."
      },
      {
        type: "novo",
        text: "Novi modul i sučelje Digitalne knjižnice (/digital-library — app/digital-library/page.tsx, components/digital-library-content.tsx, app/api/digital-library/route.ts, app/api/digital-library/[id]/pages/route.ts): brza FTS5 pretraga sadržaja stranica, pregled i uređivanje metapodataka, naslovnica i OCR stranica digitalnih knjiga te sinkronizacija s Google File Search bazom."
      },
      {
        type: "novo",
        text: "Automatsko uvrštavanje fizičkih knjiga u Digitalnu knjižnicu (app/api/library/route.ts, components/library-content.tsx, contexts/library-context.tsx): označavanjem opcije „U Digitalnoj knjižnici (obrađeno za pretragu)” unutar kartona fizičke knjige ona se automatski stvara ili ažurira u odvojenoj bazi digital_library.db (uz dvosmjernu vezu physical_book_id / digital_book_id i čuvanje podataka ako postoje indeksirane OCR stranice)."
      },
      {
        type: "poboljsanje",
        text: "Potpuna podrška u Smeću, Backupu, Dry-Run simulaciji, Brojaču prostora i Izvješćima (lib/trash.ts, lib/backup.ts, lib/backup-exports.ts, components/backup-simulation-dialog.tsx, app/api/admin/backup/route.ts, lib/storage-stats.ts, app/api/reports/period-summary/route.ts, lib/chronicle-server.ts): svih 5 odvojenih SQLite baza (app.db, physical_library.db, digital_library.db, mailcrawl.db, company_scraper.db) uključeno je u ZIP sigurnosne kopije (manifest v1.5), Excel izvoz s posebnim listom za Digitalnu knjižnicu, Dry-Run provjeru odvojenosti baza i Storage Monitor."
      }
    ]
  },
  {
    version: "v14.12.2026",
    dateLabel: "14/12/2026",
    title: "Samostalni članski portal Digitalne knjižnice (/knjiznica), pristupnica i FTS5 pretraga stranica (shema v45)",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "poboljsanje",
        text: "Digitalna knjižnica prikazuje isključivo trenutačne rezultate iz kataloga i FTS5 indeksa stranica (components/standalone-library-portal.tsx, components/digital-library-ai-search.tsx, app/api/knjiznica/instant-search/route.ts): uklonjen je spor AI prikaz odgovora i citiranih odlomaka, povećan je limit rezultata na 100 te se u stvarnom vremenu prikazuju sve podudarne knjige u sekciji „Trenutačni rezultati iz kataloga” s oznakama stranica i evidencijom pretrage."
      },
      {
        type: "novo",
        text: "SQLite FTS5 indeks punog teksta svih stranica digitalnih knjiga (shema v45 — lib/database.ts, src/db/schema/library.ts, src/db/client.ts, app/api/knjiznica/sync-digital-book/route.ts, app/api/knjiznica/instant-search/route.ts, lib/backup.ts, app/api/admin/backup/route.ts): dodana je tablica digital_book_pages i virtualna FTS5 tablica digital_book_pages_fts (tokenize='unicode61 remove_diacritics 2') s automatskim okidačima. Endpoint POST /api/knjiznica/sync-digital-book sada uz metapodatke i .webp naslovnicu prima i niz pages ([{ pdf_page, printed_page_label, content }]) te ga idempotentno sprema u bazu, dok GET /api/knjiznica/instant-search trenutačno pretražuje sve stranice svih knjiga (< 50 ms) uz poštivanje razine vidljivosti stranica i punu podršku u backupu i Dry-Run simulaciji."
      },
      {
        type: "ispravak",
        text: "Riješena greška HTTP 400 INVALID_ARGUMENT na Gemini File Searchu i uklonjeno ograničavanje pretrage na jednu knjigu (lib/digital-library-ai.ts, app/api/knjiznica/ai-search/route.ts, components/digital-library-ai-search.tsx, components/standalone-library-portal.tsx, components/library-content.tsx): pretraga sada uvijek obuhvaća cjelokupno spremište knjiga bez izbornika za pojedinačnu knjigu, a klijent Gemini API-ja automatski prelazi kroz kompatibilne profile (gemini-3.5-flash-lite → gemini-3.0-flash → gemini-2.5-flash-lite → gemini-2.5-flash, uz ThinkingLevel.MINIMAL / thinkingBudget: 0 / bez thinkingConfig / bez topK fallback) s pamćenjem ispravnog profila."
      },
      {
        type: "ispravak",
        text: "Točan broj skeniranih i OCR stranica (shema v44 — lib/database.ts, src/db/client.ts, src/db/schema/other.ts, lib/backup.ts, app/api/knjiznica/public-stats/route.ts, app/api/knjiznica/admin-telemetry/route.ts, app/api/knjiznica/sync-digital-book/route.ts): uveden stupac settings.digital_library_stats (početno sinkroniziran na 29.910 izvornih i 29.304 OCR stranica), ispravljeno parsiranje tisućica i svih polja stranica iz sinkronizacije te dodan administratorski prikaz i korekcija na portalu /knjiznica."
      },
      {
        type: "poboljsanje",
        text: "Pojačano pravilo kratkih opisnih AI odgovora i stroga razina prikaza stranica (lib/digital-library-ai.ts): obični članovi dobivaju sažet opis (2–3 rečenice po nalazu) koji potvrđuje točnost podatka bez prepisivanja cijelih stranica te isključivo stranicu fizičke knjige (`Stranica u knjizi: str. X`), dok članovi tijela Društva, moderatori i administrator vide i PDF stranicu (`Fizička knjiga: str. X | PDF: str. Y`) i citirane odlomke."
      },
      {
        type: "poboljsanje",
        text: "Optimizacija pretrage Digitalne knjižnice (< 100 ms katalog, 2–4 s AI odgovor — lib/digital-library-ai.ts, app/api/knjiznica/ai-search/route.ts, app/api/knjiznica/instant-search/route.ts, components/digital-library-ai-search.tsx, components/standalone-library-portal.tsx): uklonjeni su spori pozivi models.list() i Pro modeli iz pretrage te je fiksiran brzi lanac gemini-3.5-flash-lite → gemini-3.0-flash → gemini-2.5-flash-lite uz strogi 15-sekundni AbortController timeout, thinkingConfig { thinkingBudget: 0 }, maxOutputTokens: 1000 i topK: 5. Dodana je trenutačna lokalna SQLite pretraga pojmova tijekom tipkanja, jasan status napretka uz gumb „AI pretraga sadržaja knjiga” te dijagnostika duration_ms i model_used."
      },
      {
        type: "poboljsanje",
        text: "Sažeti opisni AI odgovori, razina prikaza stranica i točan zbroj skeniranih stranica (lib/digital-library-ai.ts, app/api/knjiznica/ai-search/route.ts, lib/database.ts, app/api/knjiznica/sync-digital-book/route.ts): AI sada vraća sažet opisni kontekst umjesto prepisivanja cijelih stranica, obični korisnici vide isključivo stranicu fizičke knjige bez PDF stranice i sirovih ulomaka, dok članovi tijela Društva, moderatori i administrator vide i PDF stranicu i citirane odlomke. Ispravljen je izračun ukupnog broja skeniranih stranica iz svih PDF/digitalnih polja metapodataka."
      },
      {
        type: "novo",
        text: "Posebna javna poveznica za registraciju novih članova (/pristupnica i /registracija — app/pristupnica/page.tsx, app/registracija/page.tsx, components/membership-application-form.tsx, app/api/knjiznica/apply-membership/route.ts) i višestruke obavijesti administratoru (components/pending-members-indicator.tsx, components/dashboard-content.tsx, components/app-sidebar.tsx, components/desktop-header-nav.tsx, components/members-content.tsx): sve prijave s web stranice mogu se izravno preusmjeriti na /pristupnica. Po predaji sustav kandidatu šalje e-mail s pregledom svih upisanih podataka, jednokratnom poveznicom za eventualnu dopunu praznih polja i uputama za uplatu članarine (HUB-3 + 2D QR), dok administrator odmah dobiva obavijest e-poštom, stalni banner na Nadzornoj ploči, globalnu značku u zaglavlju, brojač na stavci Članovi i pregled u prozoru „Što je novo?”."
      },
      {
        type: "novo",
        text: "Potpuno odvojeni članski portal Digitalne knjižnice (/knjiznica — app/knjiznica/page.tsx, components/standalone-library-portal.tsx, GET /api/knjiznica/public-stats, GET /api/knjiznica/books): odijeljen od ostatka CMS-a radi čistog sučelja i velikog broja istovremenih korisnika. Redovitim korisnicima prikazuje isključivo AI tražilicu sadržaja i broj knjiga te skeniranih stranica u bazi, uz strogu izolaciju library_only računa (components/protected-route.tsx, contexts/auth-context.tsx)."
      },
      {
        type: "novo",
        text: "Samoposlužni zahtjev za pristup i javna pristupnica za nove članove (POST /api/knjiznica/request-access, POST /api/knjiznica/apply-membership, POST /api/admin/members/approve-membership): postojeći članovi putem gumba „Zatraži pristup” primaju jednokratnu aktivacijsku poveznicu s obveznim postavljanjem nove lozinke pri prvoj prijavi, dok nečlanovi putem „Želim postati član” ispunjavaju sva članska polja uz automatski sljedni redni broj i broj u matici, obvezni prihvat Statuta i etičkog kodeksa (www.rodoslovlje.hr) te automatski e-mail za uplatu s HUB-3 uplatnicom i 2D QR kodom. Nakon evidencije uplate administrator odobrava pristup i aktivira članstvo uz slanje obavijesti."
      },
      {
        type: "novo",
        text: "Administratorski nadzor knjižnice u realnom vremenu i trajna povijest pretraga (shema v43 — digital_library_search_history, digital_library_presence, POST/DELETE /api/knjiznica/presence, GET /api/knjiznica/admin-telemetry, app/api/knjiznica/ai-search/route.ts): svaka pretraga trajno se bilježi u bazu, a administrator vidi sve metrike, korisnike trenutno spojene na bazu, njihove aktivne upite uživo i pristupnice na čekanju (uz punu podršku u backupu i Dry-Run simulaciji)."
      },
      {
        type: "novo",
        text: "Proširenje sheme knjižnice (v42 — lib/database.ts, src/db/schema/library.ts, src/db/client.ts, lib/backup.ts): u tablicu library_books dodana su polja is_digital, local_book_id, google_file_search_doc_name, digital_page_count, udk i digital_metadata uz migraciju, indekse, povrat starijih sigurnosnih kopija i Dry-Run provjeru."
      },
      {
        type: "novo",
        text: "Zaštićeni endpoint za automatski idempotentni upis i ažuriranje digitalnih knjiga (POST /api/knjiznica/sync-digital-book): provjerava zaglavlje X-Sync-Secret, dekodira cover_webp_base64 i sprema naslovnicu u UPLOAD_FOLDER (/api/uploads/...), povezuje knjige po local_book_id, google_file_search_doc_name, signaturi ili inventarnom broju te čuva postojeće fizičke podatke u katalogu uz dodavanje oznake Digitalno."
      },
      {
        type: "novo",
        text: "Izravna AI pretraga digitaliziranih knjiga putem Google Gemini File Searcha (@google/genai, lib/digital-library-ai.ts, POST /api/knjiznica/ai-search): pretražuje središnje File Search spremište (s opcionalnim filtriranjem po odabranoj knjizi), odgovara isključivo na temelju indeksiranog sadržaja uz točne reference stranica (Fizička knjiga: str. X | PDF: str. Y) te uparuje groundingChunks izvore s knjigama, naslovnicama i zapisima u našem katalogu."
      },
      {
        type: "novo",
        text: "Nova kartica „Digitalna knjižnica” i oznaka/filter „Digitalno” (components/digital-library-ai-search.tsx, components/library-content.tsx, lib/library-export.ts, lib/library-pdf.ts): dodana je AI tražilica sadržaja digitalnih knjiga s istaknutim brojevima stranica, prikazom korištenih knjiga i citiranih odlomaka, galerijom Google File Search knjiga te filterom i značkom „Digitalno” kroz katalog, detalje knjige i izvoze."
      },
      {
        type: "poboljsanje",
        text: "Objedinjena Digitalna knjižnica i 1-klik sinkronizacija svih knjiga iz Google File Search Storea (POST /api/knjiznica/sync-from-google, lib/digital-library-ai.ts, components/app-sidebar.tsx, components/desktop-header-nav.tsx, components/global-quick-search.tsx, components/settings-content.tsx, lib/inquiry-permissions.ts): uklonjena je dupla „AI Knjižnica” iz izbornika i stari Book Index RAG elementi kako bi postojala samo jedna jedinstvena Digitalna knjižnica (/library?tab=digital, uz preusmjeravanje s /ai-library), a gumb „Sinkroniziraj iz Google File Searcha” automatski povlači i povezuje sve postojeće dokumente iz Google File Search baze."
      },
      {
        type: "poboljsanje",
        text: "Konfiguracija okruženja za produkcijski Docker (docker-compose.yml, .gitignore, .dockerignore, .env.example): servis web sada učitava varijable okruženja iz .env putem env_file: - .env, dok .gitignore i .dockerignore štite prave tajne od slanja na GitHub i ugradnje u sliku kontejnera."
      },
      {
        type: "novo",
        text: "Automatski odabir najnovijeg Gemini modela i automatski failover bez prekida obrade (lib/gemini-model-manager.ts, lib/digital-library-ai.ts, lib/ai-assistant-server.ts, lib/mailcrawl/ai.ts, lib/mailcrawl/term-generator.ts, lib/mailcrawl/thank-you.ts): sustav dinamički dohvaća i 45 min predmemorira aktivne Gemini modele (od najnovijeg prema starijima, uz provjeru kompatibilnosti s File Searchom), podržava zadanu opciju „auto” u .env.example i Postavkama donacija te kod grešaka 429/503/500/404 privremeno označava zauzeti model i odmah nastavlja sa sljedećim slobodnim modelom uz potpuno očuvanje brojača i traka napretka."
      }
    ]
  },
  {
    version: "v10.12.2026",
    dateLabel: "10/12/2026",
    title: "Slanje svih sistemskih i donacijskih e-mailova putem Google Workspace Gmail API-ja (DKIM)",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Jedinstveno slanje svih sistemskih e-mailova putem Google Workspace Gmail API-ja (lib/google-auth.ts, lib/mail.ts): kada su u Postavkama povezani Google Service Account i službeni račun društva (gmailMailbox, npr. rodoslovlje@rodoslovlje.hr), svi sistemski e-mailovi (članarine, pozivnice, dopuna podataka, obavijesti tijelima, sjednice/predavanja, ankete, izvješća, rođendani, neaktivnost, zaboravljena lozinka) automatski se šalju kroz Gmail API s punim RFC 2822 MIME paketom, privitcima i ugrađenim slikama, uz ispravan DKIM potpis domene rodoslovlje.hr. SMTP ostaje isključivo rezervni kanal."
      },
      {
        type: "novo",
        text: "Potpuno prebacivanje modula Donacija & Kampanja na Google Workspace Gmail API (lib/mailcrawl/mailer.ts, lib/mailcrawl/bulk-send-state.ts, lib/mailcrawl/thank-you.ts, app/api/admin/mailcrawl/settings/test-smtp/route.ts, app/api/admin/mailcrawl/settings/send-test-email/route.ts): pojedinačni pozivi, skupna slanja, ponovni podsjetnici, zahvalnice za donacije i testni e-mailovi šalju se primarno preko Google Workspace API-ja bez potrebe za SMTP lozinkom i bez tihog pada na nepotpisani SMTP."
      },
      {
        type: "poboljsanje",
        text: "Uklonjene krute provjere SMTP polja na poslužitelju i jasno sučelje u Postavkama i Donacijama (app/api/admin/settings/test-email/route.ts, components/settings-content.tsx, components/donations-settings-panel.tsx): API rute više ne blokiraju slanje ako je aktivan Google Workspace bez upisanog SMTP-a, a u Postavkama i Donacijama prikazuje se aktivan Google Workspace Gmail API status s izravnim gumbima za testiranje veze i slanje testnih poruka."
      },
      {
        type: "novo",
        text: "Ponovno otvaranje zatvorenog predmeta istraživanja — isključivo za Administratora (lib/inquiry-permissions.ts, app/api/projects/inquiries/route.ts, components/research-inquiries-tab.tsx, components/inquiry-close-case-modal.tsx): zatvoreni predmeti i dalje su zaključani za sve korisnike, no ako netko slučajno zatvori predmet, isključivo Administrator može ga ponovno otvoriti gumbom „Ponovno otvori predmet” (uz potvrdu, vraćanje u fazu U radu / Zaprimljeno bez slanja automatskih e-mailova i upis u dnevnik rada)."
      },
      {
        type: "novo",
        text: "Zasebni modul „AI Knjižnica” (/ai-library) s popisom knjiga u AI bazi i administratorskim pregledom tokena (shema v40 — app/ai-library/page.tsx, components/book-index-search.tsx, lib/book-index-server.ts, app/api/book-index/*): AI pretraga sadržaja knjiga premještena je iz kartice unutar Knjižnice u samostalni modul bočne i gornje navigacije te brze pretrage (Ctrl+K) s čistim sučeljem tražilice, minimalnim postavkama pretrage (način i prag sličnosti) i bočnim popisom svih knjiga obuhvaćenih AI bazom vidljivim svim korisnicima modula."
      },
      {
        type: "novo",
        text: "Administratorski pregled tokena i potrošnje te pojedinačna prava pristupa za AI Knjižnicu (lib/inquiry-permissions.ts, lib/database.ts, src/db/client.ts, lib/backup.ts, app/api/admin/backup/route.ts): dodano je zasebno pravo pristupa modulu „ai_library” u Postavkama i Kartonu člana, tablice book_index_settings i book_index_search_usage pokrivene su u ZIP/JSON sigurnosnim kopijama i Dry-Run simulaciji, a Administrator u AI Knjižnici vidi dnevnu i ukupnu potrošnju tokena, maskirane pristupne tokene servisa, sustavnu Gemini kvotu te evidenciju pretraga."
      },
      {
        type: "novo",
        text: "Sinkronizacija digitalnih AI knjiga u Knjižnicu i nove oznake „Samo digitalno” / „U AI bazi” (shema v41 — lib/database.ts, src/db/client.ts, lib/backup.ts, lib/book-index-server.ts, app/api/book-index/books/sync/route.ts, components/library-content.tsx, lib/library-export.ts, lib/library-pdf.ts): sve knjige dodane digitalno u AI bazu automatski se upisuju i u Knjižnicu s oznakom „Samo digitalno”, a kod fizičkih knjiga dodane su oznake „Samo digitalno” i „Uvršteno u AI” uz filtere, Excel/CSV/PDF izvoz, gumb „Sinkroniziraj AI bazu” i izravno otvaranje kartona knjige putem /library?bookId=..."
      },
      {
        type: "poboljsanje",
        text: "Pametni fallback za „Opisno” i „Točan podatak”, obvezan opisni kontekst, citati u Istraživanja/Moj kutak i dnevni limiti (app/api/book-index/search/stream/route.ts, app/api/book-index/save-citation/route.ts, components/book-index-search.tsx, components/book-index-settings-card.tsx): kad načini „Opisno” ili „Točan podatak” ne vrate rezultat na zadanom pragu, tražilica automatski širi pretragu (niži prag, hibridni način i OCR varijanta bez dijakritika) te putem AI sažetka uvijek vraća kontekst u kojem se pojam spominje uz sažetak po knjigama, stranicama i dijelovima. Dodani su i filtriranje po odabranoj knjizi, isticanje pojmova, zadnjih 5 upita, spremanje citata u Istraživanja ili Moj kutak jednim klikom te opcijski dnevni limit upita i prag upozorenja potrošnje tokena."
      },
      {
        type: "poboljsanje",
        text: "Štedljivi hibridni prikaz konteksta u AI Knjižnici (lib/ai-assistant-server.ts, lib/book-index-server.ts, app/api/book-index/search/stream/route.ts, app/api/book-index/explain/route.ts, components/book-index-search.tsx): kartice rezultata odmah prikazuju izvorne KWIC izvatke od 2–3 rečenice oko pojma bez trošenja LLM tokena (0 tokena), u načinu „Opisno” (a u ostalima na klik gumba „Sažmi kontekst kroz knjige”) jednim skupnim AI pozivom izrađuje se sažeti pregled konteksta kroz top 5 odlomaka, a svaka kartica ima i gumb „Objasni odlomak (AI)” koji čita i sažima isključivo taj jedan paragraf uz trajnu pohranu u ai_cache i točno praćenje tokena."
      }
    ]
  },
  {
    version: "v08.12.2026",
    dateLabel: "08/12/2026",
    title: "Knjižnica — brzi ispravak naslova knjige i popup povećanje AI predloženih naslovnica",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Brzi ispravak naslova knjige na karticama, u tablici, u zaglavlju kartona i u skupnoj dopuni (contexts/library-context.tsx, components/library-content.tsx, components/library-batch-enrich-dialog.tsx): dodana je ikona olovke za trenutno uređivanje i spremanje naslova izravno s popisa knjiga ili u zaglavlju detalja knjige, kao i mogućnost ispravka naslova prije pokretanja skupne AI provjere, uz provjeru odgovora poslužitelja i potvrdu spremanja."
      },
      {
        type: "poboljsanje",
        text: "Popup povećanje AI predloženih naslovnica bez napuštanja aplikacije (components/library-cover-lightbox.tsx, components/library-content.tsx, components/library-batch-enrich-dialog.tsx): klikom na predloženu sliku naslovnice, na gumb „Povećaj sliku” ili na ikonu povećala kod dodatnih kandidata (u pojedinačnoj i skupnoj AI provjeri) otvara se veliki pregledni popup prozor (z-[70]) s dodatnim zumiranjem, nazivom knjige, izvorom slike i zatvaranjem tipkom Escape."
      },
      {
        type: "poboljsanje",
        text: "Transparentno objašnjenje i prikaz podudarajućih podataka pri AI usporedbi knjiga (app/api/ai/library-assist/route.ts, components/library-content.tsx, components/library-batch-enrich-dialog.tsx): pri svakoj pojedinačnoj ili skupnoj online provjeri AI prikazuje obrazloženje („Po čemu je AI zaključio da je to ova knjiga”), tablicu/oznake svih podudarajućih polja (Točno podudaranje / Djelomično / Zadani URL uz usporedbu Katalog ↔ Online) te upozorenje za sve uočene razlike kako bi korisnik odmah vidio na čemu se temelji podudaranje."
      }
    ]
  },
  {
    version: "v07.12.2026",
    dateLabel: "07/12/2026",
    title: "Sveobuhvatna nadogradnja Izvješća, AI asistenata, modula Financije (/finances) i stroge vidljivosti uloga (shema v39)",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Sigurnost, točnost obračuna i ispravak grešaka u modulu Izvješća (lib/report-auth-server.ts, app/api/reports/period-summary/route.ts, app/api/reports/pdf/route.ts): uvedena je stroga poslužiteljska autorizacija po prijavljenoj sesiji i pravu pristupa „reports” na svim API rutama izvješća uz upis u dnevnik rada pri prikvačivanju PDF-a; odvojeno je praćenje 1. opomene i 2. ljudskog podsjetnika za članarinu sa stopom konverzije i naplativosti, dodana je paginacija Gmail API-ja s ispravljenom gornjom granicom datuma, proračun prisutnosti (članovi i gosti) na sjednicama i predavanjima, dvojni prikaz zaprimljenih i zatvorenih istraživačkih upita s prosječnim vremenom rješavanja te ispravljen format datuma u reaktivacijama na DD/MM/YYYY."
      },
      {
        type: "novo",
        text: "Potpuna pokrivenost svih modula sustava HRD-CMS (app/api/reports/period-summary/route.ts, lib/report-pdf.ts, components/reports-content.tsx): izvješća sada uključuju kompletan lijevak kampanje donacija (spoj tablica leads, sent_registry i opt_out_registry — pozivi, AI podsjetnici, bounce, odjave, potvrde, zahvale i cilj kampanje), detaljne tablice Projekata, Knjižnice (sa skeniranjem, digitalizacijom i autorskim pravima) i Glasovanja (votes + polls), novi odjeljak Arhiv kontaktiranja članova i Obavijesti tijelima društva, te odjeljak Tijela društva, mandati pred istekom (60 dana) i higijena baze (Ne kontaktirati, Adresar, Linkovi i revizija Smeća)."
      },
      {
        type: "novo",
        text: "Predlošci, birač sekcija, usporedba razdoblja, grafikoni, Excel (.xlsx), AI sažetak i slanje tijelima (lib/report-config.ts, components/reports-charts.tsx, lib/report-excel.ts, app/api/reports/narrative/route.ts, app/api/reports/send-board/route.ts, components/report-send-board-dialog.tsx): dodani su 1-klik predlošci (Za Skupštinu, Financije i donacije, Upravni odbor, Istraživanja i matica), pojedinačni birač sekcija, usporedba s prethodnim ili lanjskim razdobljem uz dinamičke Recharts mjesečne grafikone, višelisti Excel (.xlsx) izvoz, gumb za generiranje AI uvodnog sažetka za zapisnik i izravno slanje PDF izvješća tijelima društva putem službenog HRD e-mail predloška (s testnim [TEST] načinom)."
      },
      {
        type: "novo",
        text: "AI predmemorija u SQLite bazi (shema v36) i 40-kreditna operativna rezerva za besplatnu Gemini kvotu (lib/database.ts, src/db/client.ts, lib/backup.ts, app/api/admin/backup/route.ts, lib/ai-assistant-server.ts, lib/mailcrawl/usage.ts): uvedena je trajna tablica ai_cache (pokrivena u ZIP/JSON backupu i Dry-Run sandboxu) kako se već izrađeni AI sažeci, prijevodi i dopisi ne ponavljaju na teret kvote. Uvedena je zaštita getGeminiQuotaGuard('bulk' | 'operational') s granicom od 210/250 upita za masovne kampanje donacija (uz automatski prijelaz na pametne predloške), čime je stalno osigurano 40 dnevnih kredita za operativni rad tajništva."
      },
      {
        type: "novo",
        text: "Gmail AI trijaža i otvaranje predmeta u Istraživanjima jednim klikom (app/api/ai/gmail-triage/route.ts, components/gmail-ai-triage-dialog.tsx, components/gmail-content.tsx): poruke iz sandučića najprije se besplatno filtriraju lokalno (0 kredita) radi odbacivanja odbijenih mailova i već postojećih upita/kampanja, a potom Gemini prepoznaje rodoslovne upite, ponude knjiga/suradnje i račune te predlaže najprikladnijeg istraživača iz baze. Otvaranje predmeta u Istraživanjima izvršava se jednim klikom bez automatskog slanja odgovora."
      },
      {
        type: "novo",
        text: "AI asistent u Istraživanjima i filter zastoja >30 dana (app/api/ai/inquiry-assist/route.ts, components/research-inquiries-tab.tsx): unutar kartice rada istraživača dodani su gumbi za keširani AI sažetak cijelog predmeta i pripremu nacrta odgovora ili provjere statusa za uređivanje prije slanja, kao i brzi filter „U zastoju >30 d.” za nezavršene predmete."
      },
      {
        type: "novo",
        text: "Knjižnica — Gemini Vision katalogizacija s fotografije i AI dopis za autorska prava (app/api/ai/library-assist/route.ts, components/library-content.tsx): pri dodavanju nove knjige moguće je učitati fotografiju naslovnice ili impresuma kako bi Gemini Vision automatski izvukao naslov, podnaslov, autora, izdavača, mjesto, godinu, ISBN, stranice i jezik na provjeru; na kartici „Prava korištenja” dodan je generator nacrta zamolbe za nekomercijalnu digitalizaciju i pohranu."
      },
      {
        type: "novo",
        text: "Uvoz bankovnog izvoda (CSV / CAMT.053 XML / Excel) uz strogu ljudsku potvrdu i pravo pristupa (app/api/ai/bank-statement/route.ts, components/bank-statement-import-dialog.tsx, components/members-content.tsx, lib/inquiry-permissions.ts): uvedeno je automatsko prepoznavanje članarina po OIB-u, matičnom broju i imenu te donacija (s opcionalnim Gemini uparivanjem za nejasne retke) uz otkrivanje duplikata i obavezni pregled/potvrdu prije knjiženja u app.db i mailcrawl.db. Dodano je zasebno pravo pristupa „Uvoz bankovnog izvoda (CSV / XML / Excel)” (member_action_uvoz_bankovnog_izvoda)."
      },
      {
        type: "novo",
        text: "AI nacrti zapisnika sjednica, narativa Ljetopisa i Čuvar kvalitete baze na Nadzornoj ploči (app/api/ai/meeting-minutes/route.ts, app/api/ai/chronicle-draft/route.ts, app/api/dashboard/health-guardian/route.ts, components/meeting-detail-dialog.tsx, components/chronicle-content.tsx, components/dashboard-health-guardian.tsx, components/dashboard-content.tsx): dodana je izrada formalnih nacrta zapisnika iz dnevnog reda i prisutnosti, literarni AI prijedlog za Ljetopis te panel „Čuvar kvalitete baze i AI operativna kvota” koji s 0 AI kredita prati duplikate, krive datume, nedostajuće OIB-e/e-mailove, mandate pred istekom (<60 dana), zastoje u istraživanjima (>30 dana), kandidate za 2. podsjetnik i stanje dnevne Gemini kvote."
      },
      {
        type: "novo",
        text: "Zasebni modul Financije i članarine (/finances) i rasterećenje modula Članovi (app/finances/page.tsx, components/finances-content.tsx, components/members-content.tsx): izdvojen je posvećeni ekran za blagajnu i naplatu koji spaja evidenciju članarina i dugovanja, brzi unos uplata s trenutnim izračunom statusa, 1. opomenu i 2. ljudski podsjetnik, uvoz bankovnog izvoda (CSV / CAMT.053 XML / Excel) te sažetak donacija, dok je alatna traka u Članovima rasterećena čistim prečacem na Financije."
      },
      {
        type: "poboljsanje",
        text: "Grupirana navigacija u 6 logičkih cjelina, očišćena gornja traka, uloge i 1-klik predlošci prava pristupa (components/app-sidebar.tsx, components/desktop-header-nav.tsx, components/global-quick-search.tsx, lib/inquiry-permissions.ts, components/access-rights-editor.tsx, components/settings-access-tab.tsx, app/members/[id]/page.tsx, components/settings-content.tsx, components/projects-content.tsx, components/meeting-detail-dialog.tsx): bočni izbornik presložen je u 6 jasnih skupina (Početak, Članstvo i tijela, Financije i donacije, Stručni rad i baština, Komunikacija i dokumenti, Izvještaji i sustav), preimenovani su Arhiv građe, E-pošta (Inbox) i Dnevnik rada, uklonjeni su duplicirani gumbi iz gornje trake i duplikat kartice Donacija iz Postavki (/settings -> /admin/donations?tab=settings) te suvišna kartica Istraživanja iz dijaloga Projekta. Uvedeno je 6 brzih 1-klik predložaka uloga (Tajnik, Blagajnik, Istraživač, Knjižničar, Član odbora, Obični član), uklonjeno mrtvo pravo notifications, spojena preklapajuća akcijska prava (uz punu unatrag kompatibilnost) te omogućeno uređivanje zapisnika i AI nacrta svim korisnicima s pravom Sjednice → Uredi."
      },
      {
        type: "novo",
        text: "Knjižnica — online AI provjera i dopuna knjiga s naslovnicom i oznakama „✨ AI” (shema v37: lib/database.ts, src/db/client.ts, src/db/schema/library.ts, lib/backup.ts, app/api/ai/library-assist/route.ts, components/library-content.tsx): pri pregledu knjige dodan je gumb „Provjeri i dopuni online (AI)” koji pretražuje Google Books, Open Library i web izvore, predlaže nedostajuće podatke i naslovnicu (uz lokalno preuzimanje u uploads/ i provjeru u Dry-Run backupu), a svako polje koje popuni AI trajno nosi oznaku „✨ AI” i žuti okvir dok se ručno ne izmijeni ili potvrdi."
      },
      {
        type: "poboljsanje",
        text: "Osobni 2. podsjetnik za donacije bez spominjanja tvrtke (lib/mailcrawl/ai.ts): prvi i završni follow-up podsjetnici (kako AI generiranje tako i pametni predložak) obraćaju se izravno kontakt osobi bez spominjanja naziva tvrtke ili organizacije u predmetu ili tekstu poruke."
      },
      {
        type: "ispravak",
        text: "Ispravak fokusa prozora „Što je novo?” i stroga vidljivost modula prema dozvolama člana (components/dashboard-content.tsx, components/dashboard-health-guardian.tsx, components/app-sidebar.tsx, components/desktop-header-nav.tsx, components/global-quick-search.tsx, components/protected-route.tsx): prozor „Što je novo?” spušten je ispod sloja modalnih dijaloga (z-[45]) te se zatvara trenutno pri odabiru bilo koje stavke ili čestitke bez zamrzavanja ekrana, sve stavke u njemu vode izravno na odredišni modul, a članovima se u izborniku, Nadzornoj ploči i brzoj pretrazi prikazuju isključivo moduli za koje imaju izričito odobrenu dozvolu."
      },
      {
        type: "ispravak",
        text: "Ispravak Gemini API greške 400 kod AI asistenta u Knjižnici, Zapisnicima i Ljetopisu (lib/ai-assistant-server.ts): ograničeno je slanje thinkingConfig parametra isključivo na modele gemini-2.5-flash uz automatski ponovni pokušaj bez thinkingConfig/responseMimeType postavki i automatski fallback modela kod statusa 404/503."
      },
      {
        type: "ispravak",
        text: "Poboljšano pronalaženje, pregled i lokalno preuzimanje slika naslovnica knjiga putem AI asistenta u Knjižnici (lib/ai-assistant-server.ts, app/api/ai/library-assist/route.ts, components/library-content.tsx): dodano je Gemini Google Search uzemljenje (useGoogleSearch), pretraga slika putem Serper Images i Tavily include_images, automatsko izvlačenje naslovnice iz og:image / twitter:image / JSON-LD metapodataka pronađenih knjižara i kataloga te Open Library ISBN fallback, provjera stvarnog formata slike (magic bytes) uz inline serverski pregled, podrška za odabir između više pronađenih kandidata naslovnice i robusno preuzimanje s browser zaglavljima u lokalnu mapu privitaka."
      },
      {
        type: "novo",
        text: "Knjižnica — evidencija knjiga koje više nisu u fondu Društva s opcionalnom napomenom lokacije (shema v38: lib/database.ts, src/db/schema/library.ts, src/db/client.ts, lib/backup.ts, contexts/library-context.tsx, components/library-content.tsx, lib/library-export.ts, lib/library-pdf.ts): u kartonu knjige dodana je opcija „Knjige više nema u fondu Društva” (`missing_from_collection`) s opcionalnim poljem za upis gdje se knjiga nalazi (`missing_location_note`, prazno ako nije poznato), uz crvenu oznaku „Nije u fondu”, posebnu karticu i filter „Nije u fondu” u pregledu knjižnice, pretragu po napomeni lokacije te prikaz u Excel, CSV i PDF izvozima i provjeru u Dry-Run backupu."
      },
      {
        type: "novo",
        text: "Knjižnica — web stranica izvora po knjizi, skupna AI dopuna više knjiga i novi kartični prikaz s većim naslovnicama (shema v39: lib/database.ts, src/db/schema/library.ts, src/db/client.ts, lib/backup.ts, contexts/library-context.tsx, lib/library-export.ts, app/api/ai/library-assist/route.ts, components/library-batch-enrich-dialog.tsx, components/library-content.tsx): dodan je stupac source_url kako bi se za svaku knjigu mogla spremiti web stranica (knjižara, nakladnik, katalog) s koje AI izravno povlači tekst, JSON-LD i sliku naslovnice; uveden je modal za skupnu AI dopunu do 15 knjiga odjednom s obveznom ljudskom potvrdom prije spremanja; katalog knjiga presložen je u zadani kartični prikaz s znatno većim naslovnicama (uz izravno povećanje klikom i preklopnik na tablični prikaz sa sličicama naslovnica)."
      }
    ]
  },
  {
    version: "v06.12.2026",
    dateLabel: "06/12/2026",
    title: "Sveobuhvatna nadogradnja sustava donacija, AI batchinga, isporučivosti i novog vizualnog upravljanja",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Novi vizualni centar za upravljanje donacijama i kampanjama (components/donations/donations-overview-panel.tsx, components/donations/donations-sent-panel.tsx, components/donations/donations-ledger-panel.tsx, components/donations-content.tsx): uveden je standardizirani SectionTabsBar izbornik sa 6 modula — Pregled i analitika (cilj kampanje, interaktivni lijevak, mjesečni grafikon donacija i akcije koje čekaju pažnju), Prikupljanje, Za slanje (ocjena kvalitete A/B/C i Review & Next tok „Pošalji i sljedeći”), Poslani mailovi (statusni filtri, proširivi pregled teksta, vremenska crta i praćenje odgovora), Knjiga donacija (potvrde za knjigovodstvo, suglasnost za javnu zahvalu, zahvalnice i izvoz u Excel) te Postavke kampanje."
      },
      {
        type: "novo",
        text: "Batch Gemini AI generiranje nacrta (6× brže) i automatska ocjena kvalitete kontakata (lib/mailcrawl/scoring.ts, lib/mailcrawl/ai.ts, app/api/admin/mailcrawl/leads/bulk-generate/route.ts): kandidati se automatski boduju u razrede A, B i C prema vlastitoj domeni, kontakt osobi, opisu i OIB-u; skupna AI priprema obrađuje po 6 kontakata u jednom Gemini pozivu uz poštivanje RPM ograničenja iz postavki."
      },
      {
        type: "novo",
        text: "Automatsko skeniranje Gmail sandučića za neisporučene mailove (bounce) i 1-klik odjava (lib/mailcrawl/bounce-scanner.ts, app/api/admin/mailcrawl/sent-registry/scan-bounces/route.ts, lib/mailcrawl/unsubscribe.ts, app/api/public/mailcrawl/unsubscribe/route.ts): detekcija Mail Delivery Subsystem obavijesti jednim klikom te dodana List-Unsubscribe zaglavlja i potpisana 1-klik poveznica za odjavu."
      },
      {
        type: "poboljsanje",
        text: "Veća konverzija, isporučivost i ispravljeni automatski tekstovi (lib/mailcrawl/mailer.ts, lib/mailcrawl/hub3.ts, lib/mailcrawl/text-helpers.ts, lib/mailcrawl/ai.ts): aktivirano polje campaign_goal u svim AI/predložak tekstovima, dodan SEPA EPC QR kod uz otvoreni HUB-3A 2D barkod, argument porezne olakšice (do 2% prihoda) i potvrde za knjigovodstvo, kratki ljudski follow-up podsjetnici, ispravljen vokativ i detekcija spola u pozdravu, uklonjeni emojiji i birokratski izrazi te dodan skriveni preheader i čist tablični HTML."
      },
      {
        type: "ispravak",
        text: "Kontrola duplikata, validacija adresa i sigurnosni ispravci (lib/mailcrawl/db.ts, lib/mailcrawl/scraper.ts, lib/mailcrawl/mx-check.ts, lib/mailcrawl/bulk-send-state.ts, src/services/scrapers/croatiaBizScraper.ts): popravljen updateSentItemEmail (ažurira i email_norm), proširena provjera duplikata po domeni/nazivu u sent_registry i pri uređivanju leada, re-sortiranje e-mailova po vlastitoj domeni u scraperu, ispravak /i buga kod vađenja kontakt osobe, MX provjera pri Excel/ručnom uvozu, uklonjen globalni NODE_TLS_REJECT_UNAUTHORIZED='0', dodana [TEST] oznaka i tvrdi server-side dnevni limit + cooldown za podsjetnike."
      },
      {
        type: "novo",
        text: "Cjeloviti sustav pravila, Split-View Studija i osobnih AI podsjetnika za ne-donatore (lib/mailcrawl/followup-rules.ts, lib/mailcrawl/followup-rules-server.ts, lib/mailcrawl/ai.ts, components/donations/donations-followup-modal.tsx, components/donations/donations-sent-panel.tsx): uvedena su tvrda poslužiteljska pravila za sve podsjetnike (trajna zabrana slanja donatorima, bounce i odjavljenim adresama te kontaktima s oznakom Ne kontaktirati; automatsko preskakanje primatelja koji su odgovorili, kontrola hlađenja, faznog limita i dnevnog limita), fazno-prilagođeno Gemini AI generiranje osobnih ljudskih podsjetnika (1. ljubazno javljanje i 2. završni podsjetnik bez pritiska) pojedinačno i skupno (6× po pozivu bez slanja e-mailova), Split-View Studio podsjetnika s HTML pretpregledom uživo (HUB-3A/SEPA QR), navigacijom Prethodni/Sljedeći i opcijom slanja [TEST] podsjetnika."
      },
      {
        type: "novo",
        text: "Drugi ljudski podsjetnik za plaćanje članarine, pravilo hlađenja (21 dan) i filter neplaćenih članova (lib/member-payment-reminders.ts, components/payment-reminder-dialog.tsx, components/members-content.tsx, app/api/admin/notifications/payment-reminders/route.ts, components/settings-content.tsx): uveden je novi namjenski filter „PODSJETNIK ČLANARINE” u Registru članova (obuhvaća sve nepodmirene članove — aktivne dužnike DUG i neaktivne/ispisane bez uplate) s jednim klikom za slanje 2. ljudskog podsjetnika svim filtriranim članovima, uređivim predloškom koji ističe oslonac rada Društva na članarinama i ugrađuje datum prethodne opomene ({{lastReminderDate}}), podesivim razdobljem hlađenja (zadano 21 dan), strogim isključivanjem preminulih, počasnih, oslobođenih, Ne kontaktirati te članova s novijom uplatom, kao i kronološkom evidencijom faza podsjetnika (payment_reminder_count, payment_reminder_history — shema v35 uz ažurirani backup Dry-Run audit)."
      }
    ]
  },
  {
    version: "v03.12.2026",
    dateLabel: "03/12/2026",
    title: "Najava predavanja za određeni mjesec bez točnog datuma (podsjetnik do potvrde termina)",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Unos predavanja u najavu za određeni mjesec bez točnog datuma (lib/lecture-schedule.ts, components/add-lecture-dialog.tsx, components/lectures-content.tsx, components/lecture-detail-dialog.tsx): prilikom dodavanja ili uređivanja predavanja sada je moguće odabrati način „U najavi (samo mjesec)” i odabrati okvirni mjesec i godinu (status „U najavi”) dok točan dan održavanja još nije dogovoren."
      },
      {
        type: "novo",
        text: "Podsjetnici za najavljena predavanja na Nadzornoj ploči, u popisu i kalendaru predavanja (components/dashboard-content.tsx, components/lectures-content.tsx, components/global-quick-search.tsx): najavljena predavanja stalno se ističu u bloku podsjetnika s oznakom hitnosti („U najavi — čeka se datum”, „Tekući mjesec — dogovori datum”, „Prošao planirani mjesec — postavi datum!”) i unutar odgovarajućeg mjeseca na kalendaru."
      },
      {
        type: "poboljsanje",
        text: "Brza potvrda točnog datuma i automatski prijelaz u redovna pravila (app/api/lectures/route.ts, contexts/lectures-context.tsx, lib/event-pdf.ts, app/api/reports/period-summary/route.ts, lib/chronicle-server.ts): gumbom „Postavi točan datum” u podsjetniku ili detaljima predavanje odmah prelazi u status „Zakazano”, upisuje se u kalendar na odabrani dan, automatski kreira Google Drive mapu događaja, omogućuje slanje službenih poziva članovima te ulazi u periodička izvješća i Ljetopis (dok je u najavi, izuzeto je iz službenih izvješća i slanja poziva)."
      },
      {
        type: "poboljsanje",
        text: "Nadogradnja sheme baze na verziju 34 (DB_SCHEMA_VERSION = 34 / DRIZZLE_SCHEMA_VERSION = 34): dodani su stupci date_tbd i planned_month u tablicu lectures (lib/database.ts, src/db/client.ts, src/db/schema/other.ts, lib/backup.ts uključujući restoreDatabase() i Dry-Run provjeru) te podrška za YYYY-MM format u formatDateDMY (lib/utils.ts)."
      }
    ]
  },
  {
    version: "v02.12.2026",
    dateLabel: "02/12/2026",
    title: "Ispravak greške pri otvaranju kartona člana",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "ispravak",
        text: "Ispravljena React greška #310 pri otvaranju kartona pojedinog člana (app/members/[id]/page.tsx): hook React.useMemo za kontrolu numeracije članova (numberingAudit) premješten je iznad ranog uvjetnog povratka komponente kako bi se svi React hookovi pozivali dosljedno pri svakom renderiranju, te je ispravljen prikaz hrvatskih dijakritičkih znakova u tekstu učitavanja na stranici članova (app/members/page.tsx)."
      }
    ]
  },
  {
    version: "v01.12.2026",
    dateLabel: "01/12/2026",
    title: "Google Drive pohrana za Istraživanja, Sjednice, Predavanja i Gostovanja te automatski Excel backup članova i knjižnice",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Automatske mape predmeta u „Istraživanja društva” na Google Driveu (lib/inquiry-drive.ts, lib/database.ts, src/db/client.ts, src/db/schema/other.ts, app/api/projects/inquiries/route.ts): prilikom ručnog otvaranja predmeta ili prebacivanja upita iz Gmail Inboxa sustav automatski pronalazi ili stvara glavnu mapu „Istraživanja društva” unutar Google Drive mape Društva te za svaki predmet kreira privatnu podmapu formata „#<ID> - <Ime i prezime> - <Predmet>” (Opcija A — privatno s ovlaštenim pregledom i preuzimanjem kroz CMS) i automatski upisuje njezin link u polje vanjske poveznice predmeta (external_link)."
      },
      {
        type: "novo",
        text: "Google Drive pohrana slika i priloga za Sjednice, Skupštine, Sastanke, Predavanja i Gostovanja u mapi „SJEDNICE I PREDAVANJA” (lib/event-drive.ts, app/api/events/upload/route.ts, app/api/events/drive/route.ts, components/meeting-detail-dialog.tsx, components/lecture-detail-dialog.tsx, components/meetings-content.tsx, components/lectures-content.tsx): svaka sjednica, skupština, sastanak, predavanje, rodoslovno druženje i gostovanje dobiva privatnu podmapu formata „YYYY-MM-DD - Vrsta - Naslov (#ID)” unutar mape „SJEDNICE I PREDAVANJA”. Sve slike, galerije i dokumenti (do 50 MB) spremaju se i prikazuju izravno s Google Drivea bez opterećenja hosting diska i sinkronizirani su s Trash/Undelete sustavom (lib/trash.ts)."
      },
      {
        type: "novo",
        text: "Izravan prijenos i streaming datoteka s Google Drivea bez opterećenja hosting diska (app/api/projects/inquiries/upload/route.ts, app/api/projects/inquiries/drive/route.ts, components/research-inquiries-tab.tsx): sve datoteke učitane u predmet (ručno do 50 MB ili kao privitci iz Gmaila) prenose se izravno u podmapu predmeta na Google Driveu bez pohrane na disk servera, a ovlašteni korisnici i dodijeljeni istraživači otvaraju ih i preuzimaju putem autoriziranog streaming proxyja. Brisanje, spajanje predmeta i povrat iz Smeća (lib/trash.ts) sinkronizirani su s Google Drive smećem i mapama."
      },
      {
        type: "poboljsanje",
        text: "Uklonjeni privremeni alati za migraciju na Google Drive nakon završene migracije (components/research-inquiries-tab.tsx, components/meetings-content.tsx, components/lectures-content.tsx): uklonjeni su gumbi „Migracija na Drive”, modalni čarobnjaci i migracijski API krajnje točke iz Istraživanja, Sjednica i Predavanja dok kompletna izravna Google Drive pohrana i pregled priloga ostaju u punoj funkciji."
      },
      {
        type: "novo",
        text: "Automatski Excel izvoz članova i knjižnice uz svaki backup (lib/backup-exports.ts, lib/backup.ts): pri svakom automatskom i ručnom Dropbox backupu sustav osim arhive backup_<timestamp>.zip automatski generira i prenosi dvije zasebne Excel datoteke sa svim podacima — clanovi_export_<timestamp>.xlsx (listovi Članovi, Uplate članova, Funkcije u tijelima) i knjiznica_export_<timestamp>.xlsx (listovi Knjige, Časopisi), te ih ujedno ugrađuje i unutar samog ZIP-a (exports/) uz provjeru u Dry-Run simulaciji povrata."
      },
      {
        type: "poboljsanje",
        text: "Nadogradnja sheme baze na verziju 33 (DB_SCHEMA_VERSION = 33 / DRIZZLE_SCHEMA_VERSION = 33): dodani su stupci drive_folder_id i drive_folder_url u tablice research_inquiries, meetings i lectures te settings.googleDriveResearchFolderId i settings.googleDriveEventsFolderId (uključujući Postavke -> Google Drive, povrat starijih backupova u restoreDatabase() i Dry-Run provjeru u lib/backup.ts)."
      }
    ]
  },
  {
    version: "v30.11.2026",
    dateLabel: "30/11/2026",
    title: "Globalna ikona rođendanske torte (±2 dana) uz „Što je novo?” na svim modulima",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Globalni podsjetnik za rođendane (±2 dana) s ikonom torte u zaglavlju svih modula (lib/birthdays.ts, components/birthday-indicator-button.tsx, components/dashboard-content.tsx, components/desktop-header-nav.tsx, components/app-sidebar.tsx, app/admin/donations/page.tsx): kad god barem jedan živući i neispisani član na dan prijave ima, je imao ili će imati rođendan unutar ±2 dana, uz gumb „Što je novo?” i na gornjoj traci svih modula (na računalu i mobitelu) automatski se prikazuje mala ikona torte s brojačem slavljenika; kad nema takvih rođendana, ikona se ne prikazuje."
      },
      {
        type: "novo",
        text: "Pregled slavljenika i filtrirani prikaz u Registru članova (components/birthday-indicator-button.tsx, components/members-content.tsx): klik na ikonu torte otvara dijalog koji prikazuje isključivo članove unutar prozora ±2 dana (uz relativnu oznaku „Jučer”, „Danas!”, „Sutra”, „Za 2 dana”, „Prije 2 dana”, datum rođenja, godine, poštivanje zabrane „Ne kontaktirati” te mogućnost slanja čestitke za ovlaštene korisnike), kao i izravni prečac „Prikaži u Članovima” (/members?birthday=1) s posebnim filterom za rođendane ±2 dana."
      }
    ]
  },
  {
    version: "v28.11.2026",
    dateLabel: "28/11/2026",
    title: "Praćenje kvota besplatnih API alata i centralni Gemini API rate limiter (9/10 RPM)",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "poboljsanje",
        text: "Uklanjanje halucinacija mjesta i neprovjerenih činjenica u AI tekstovima i scraperu modula Donacije (lib/mailcrawl/ai-guardrails.ts, lib/mailcrawl/ai.ts, lib/mailcrawl/thank-you.ts, lib/mailcrawl/scraper.ts, lib/mailcrawl/serper.ts, components/donations-content.tsx): AI pozivi i brzi predlošci (uključujući zahvale donatorima) sada potpuno izostavljaju nagađanje gradova/mjesta i lažnu familijarnost („Prateći Vaš rad...”), koriste sniženu temperaturu (0,35) i ugrađenu provjeru svakog izlaza protiv neovlaštenih lokacija, izmišljenih godina/tradicija i nepopunjenih oznaka (uz automatski korektivni pokušaj i siguran povrat na provjereni predložak), dok scraper mjesto preuzima isključivo iz potvrđenog poštanskog broja ili eksplicitne oznake adrese bez slijepe zamjene pojmom pretrage."
      },
      {
        type: "ispravak",
        text: "Jasno odvojena AI priprema nacrta od slanja e-mailova u modulu Donacije i kampanje (components/email-send-progress-banner.tsx, lib/bulk-email-stream.ts, app/api/admin/mailcrawl/leads/bulk-generate/route.ts, components/donations-content.tsx): dodan je posebni način prikaza mode=\"prepare\" za traku napretka (prikazuje „Pripremljeno: X / Y”, bedž „Bez slanja e-pošte”, tekst „Trenutno pripremam nacrt” i gumb „Zaustavi pripremu” umjesto obmanjujućih poruka za slanje), akcije „AI pripremi” i „Brzi predložak” vizualno su odvojene od gumba „Pošalji odabrane” uz izričitu napomenu da se e-mailovi šalju isključivo klikom na gumbe za slanje."
      },
      {
        type: "novo",
        text: "Izvoz knjiga u modulu Knjižnica (/library, lib/library-export.ts, lib/library-pdf.ts, app/api/library/export/pdf/route.ts, components/library-content.tsx): putem izbornika „Izvezi knjige” moguće je izvesti trenutno filtrirane knjige ili cijeli katalog u Excel tablicu (.xlsx), CSV datoteku (.csv s UTF-8 BOM kodiranjem) ili službeni A4 Landscape PDF katalog s ugrađenim hrvatskim znakovima, sažetkom fonda, statusima prava/digitalizacije i evidencijom posudbi (uz upis u Dnevnik aktivnosti)."
      },
      {
        type: "novo",
        text: "FIFO redoslijed u modulu Istraživanja (/research, lib/inquiry-grouping.ts, lib/database.ts, components/research-inquiries-tab.tsx): svi istraživački predmeti u sve tri faze (Zaprimljeno, U radu, Završeno) i mrežnom prikazu sada se zadano slažu strogo po redoslijedu zaprimanja (FIFO — najstariji prvi, uz oznaku FIFO #rednog broja i dana čekanja na nedodijeljenim upitima te brzi preklopnik redoslijeda)."
      },
      {
        type: "novo",
        text: "Grupiranje više e-mailova istog podnositelja u jedan istraživački predmet bez gubitka sadržaja i privitaka (components/gmail-inquiry-link-modal.tsx, components/gmail-content.tsx, app/api/projects/inquiries/route.ts, app/api/gmail/route.ts): kod prebacivanja poruke iz Gmail Inboxa („U istraživanje” ili „Pridruži predmetu”) sustav automatski prepoznaje postojeće otvorene predmete iste osobe ili niti razgovora, omogućuje pripajanje dopune u postojeći predmet (čuvajući izvorni FIFO datum zaprimanja, objedinjeni kronološki tekst, SHA-256 deduplikaciju identičnih datoteka i sigurno preimenovanje istoimenih privitaka) te na svim grupiranim porukama u Inboxu prikazuje zajedničku značku predmeta."
      },
      {
        type: "novo",
        text: "Brzo prosljeđivanje naknadne dopune dodijeljenom istraživaču i spajanje postojećih otvorenih predmeta za Administratora (components/inquiry-merge-modal.tsx, components/research-inquiries-tab.tsx): kada dopuna stigne na predmet koji je već u radu, jednim klikom moguće je poslati samo novu dopunu i njezine privitke zaduženom istraživaču (uz naručitelja u CC-u, odabir privitaka i [TEST] opciju), a Administrator putem alata „Spoji predmete” može naknadno objediniti više otvorenih predmeta u jedan glavni uz sigurnosno spremanje spojenih zapisa u Smeće."
      },
      {
        type: "poboljsanje",
        text: "Dodan stupac source_messages u tablicu research_inquiries (DB_SCHEMA_VERSION = 31 / DRIZZLE_SCHEMA_VERSION = 31) i uključen u provjeru sheme, povrat baze i Dry-Run test sigurnosne kopije (lib/database.ts, src/db/client.ts, lib/backup.ts)."
      },
      {
        type: "poboljsanje",
        text: "Uveden je centralni globalni red čekanja (Rate Limiter) za sve Google Gemini API pozive (lib/mailcrawl/gemini-rate-limiter.ts, lib/mailcrawl/ai.ts, lib/mailcrawl/thank-you.ts, lib/mailcrawl/term-generator.ts, lib/mailcrawl/usage.ts): svi pozivi (izrada i personalizacija ponuda, AI zahvale, generiranje pojmova za pretragu, testiranje ključa i dohvat modela) sada idu strogo sekvencijalno kroz jedan zajednički FIFO red (concurrency = 1, uklonjeno paralelno slanje u bulk-generate i crawl rutama) s minimalnim razmakom od 6.700 ms, kliznim 60-sekundnim prozorom od najviše 9 zahtjeva (+ 500 ms sigurnosne margine), automatskim 429 oporavkom (pauza cijelog reda 15 s -> 30 s -> 60 s do 3 pokušaja), živom sinkronizacijom RPM brojača na dashboardu Donacija te jasnim prikazom statusa pauze („Pauza zbog API limita (9/10 RPM)...”) u zapisnicima i traci napretka."
      },
      {
        type: "novo",
        text: "Metrika preostalih kvota besplatnih API alata u modulu Donacije i kampanje (lib/mailcrawl/usage.ts, lib/mailcrawl/db.ts -> api_usage_logs, app/api/admin/mailcrawl/quota/route.ts, components/donations-quota-panel.tsx, components/donations-content.tsx): dodan je pregledni panel s 4 kartice koji u stvarnom vremenu prikazuje preostale kredite i potrošnju za Google Gemini AI (dnevni RPD ciklus, trenutni RPM i potrošeni tokeni), Serper.dev (ukupni paket), Tavily Search (mjesečni ciklus uz include_usage=true) i Firecrawl (izravna sinkronizacija uživo putem /v2/team/credit-usage API-ja uz lokalnu rezervu), s vizualnim trakama napretka, upozorenjima pri iscrpljenju, brzim linkovima na nadzorne ploče i gumbom „Kalibriraj”."
      },
      {
        type: "poboljsanje",
        text: "Dodana tablica api_usage_logs u bazu donacija (mailcrawl.db) te u potpunosti pokrivena u Dry-Run provjeri i JSON izvozu sigurnosnih kopija (lib/backup.ts, app/api/admin/backup/route.ts); tekstualni pomoćnici za donacije izdvojeni su u lib/mailcrawl/text-helpers.ts radi strožeg razdvajanja klijentskog i poslužiteljskog koda."
      }
    ]
  },
  {
    version: "v27.11.2026",
    dateLabel: "27/11/2026",
    title: "Personalizirana e-mail zahvala za donaciju tvrtkama i fizičkim osobama",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Unificirana i strogo sljedna numeracija članova (lib/member-numbering.ts, app/api/members/route.ts, components/add-member-dialog.tsx, app/members/[id]/page.tsx, components/member-details-dialog.tsx, components/member-numbering-audit-dialog.tsx, components/members-content.tsx): redni broj upisa člana (Br. prijavnice) i broj u matici (Br. matice) sada su uvijek unificirani u 3-znamenkastom formatu bez mogućnosti duplikata ili preskakanja brojeva na svim budućim upisima, uz ugrađenu dijagnostiku „Kontrola matičnih brojeva” u Registru članova za otkrivanje i ispravak postojećih duplikata, rupa u sljednosti i članova bez broja."
      },
      {
        type: "novo",
        text: "Višestruki odabir i skupno trajno brisanje stavki u modulu Smeće (/trash, lib/trash.ts -> permanentlyDeleteTrashItems, app/api/trash/route.ts, components/trash-content.tsx): Administrator sada može u Smeću označiti više obrisanih stavki odjednom (pojedinačnim kvačicama ili putem „Označi sve vidljive”, na stolnom i mobilnom prikazu) te jednim klikom na „Trajno obriši označeno” nepovratno ukloniti samo označene stavke uz potvrdni modal i upis u Dnevnik aktivnosti."
      },
      {
        type: "ispravak",
        text: "Ispravljena lažna greška „Krivi datum” / „Krivi format” nakon odabira valjanog datuma iz kalendara (lib/date-validation.ts, components/ui/input.tsx, components/ui/date-or-year-input.tsx, contexts/members-context.tsx, src/services/member-service.ts, app/members/[id]/page.tsx, components/member-details-dialog.tsx, components/add-member-dialog.tsx, components/members-content.tsx, components/admin-members-cleanup-dialog.tsx): datumi odabrani iz kalendara (DD/MM/YYYY) sada se automatski pretvaraju u standardni ISO format (YYYY-MM-DD) odmah u stanju aplikacije i pri spremanju članova i uplata, ispravljena je kontrola DateFormattedInput (uklonjena mutacija DOM ref-a), omogućeno je prepoznavanje starih zapisa uplata s iznosom (npr. '16. 09. 2025.: 10€') i znakova '-', proširena je donja granica godine na 1800, dodan je brzi gumb „Prihvati ISO” u alatu za čišćenje te jasniji prikaz točno problematičnog polja (Datum rođenja, Datum ispisa, Datum smrti) u tablici članova."
      },
      {
        type: "novo",
        text: "Proširena statistika istraživačkih upita i ankete zadovoljstva korisnika u Generatoru periodičkih izvješća (/reports, app/api/reports/period-summary/route.ts, components/reports-content.tsx, lib/report-pdf.ts): u Sumarni i Detaljni izvještaj (web prikaz, čisti tekst, CSV i A4 Landscape PDF) dodan je točan prikaz broja zaprimljenih upita u razdoblju, koliko ih je proslijeđeno istraživačima i točno kojima (uz broj predmeta u postupku i završenih po istraživaču), koliko ih je još u postupku a koliko završenih, te potpuna statistika poslanih i ispunjenih anketa zadovoljstva (stopa odgovora, prosječne ocjene po svih 5 pitanja i spremnost za financijsku podršku Društvu)."
      },
      {
        type: "poboljsanje",
        text: "Stalno vidljiva gornja tražilica u Registru članova s globalnom pretragom kroz sve članove neovisno o aktivnim filterima (contexts/members-context.tsx, components/members-content.tsx): traka za pretraživanje sada ostaje fiksirana pri vrhu ekrana tijekom skrolanja (i na računalu i na mobitelu) te prilikom unosa pretražuje sve članove (aktivne, neaktivne, ispisane, preminule, na čekanju i s oznakom „Ne kontaktirati”, uključujući pretragu bez dijakritika i s obrnutim redoslijedom riječi) neovisno o uključenom filteru."
      },
      {
        type: "novo",
        text: "Trajno brisanje stavki iz Smeća i opcija pražnjenja Smeća za Administratora (lib/trash.ts -> permanentlyDeleteTrashItem, emptyTrash; app/api/trash/route.ts; components/trash-content.tsx): Administrator u modulu Smeće (/trash) sada može svaku obrisanu stavku trajno i nepovratno obrisati (iz tablice, mobilnog prikaza ili detalja stavke) ili putem gumba „Isprazni smeće” očistiti sve aktivne zapise u smeću uz obaveznu potvrdu i evidenciju u Dnevniku aktivnosti, pri čemu povijest već vraćenih stavki ostaje sačuvana."
      },
      {
        type: "ispravak",
        text: "Uklonjeno dvostruko uzastopno spominjanje „Pavao Ritter Vitezović” u e-mailovima zahvale za donaciju i ostalim predlošcima (lib/mailcrawl/ai.ts -> normalizeOrganizationName, lib/hrd-email-system.ts -> deduplicateHrdOrganizationName, lib/mailcrawl/thank-you.ts): ispravljen je uzorak koji nije prepoznavao hrvatske navodnike („…”) pa je uz postojeći naziv ponavljao još jedan „Pavao Ritter Vitezović”, dodana je zaštita od ponavljanja u centralnom generatoru e-pošte te je uklonjeno dupliciranje potpisa u podsjetnicima za članarinu i rođendanskim čestitkama."
      },
      {
        type: "poboljsanje",
        text: "Prioritet aktivne funkcije u Društvu ispred uloge „Administrator” u svim potpisima e-pošte i zaglavljima pošiljatelja (lib/utils.ts -> matchMemberForUser, resolveUserSocietyRoleLabel, resolveSenderSignoff, buildClientSenderIdentity; lib/sender-role-server.ts -> resolveServerSenderIdentity; lib/hrd-email-system.ts): kada je ista osoba istovremeno Administrator sustava i nositelj funkcije u Društvu (npr. Predsjednik/ca izvršnog odbora), potpis u Gmailu, istraživanjima, obavijestima tijelima, pozivnicama, podsjetnicima, zahvalama za donacije i anketama automatski prikazuje funkciju u Društvu umjesto „Administrator”, dok se „Administrator” koristi isključivo ako osoba nema aktivnu funkciju."
      },
      {
        type: "ispravak",
        text: "Potpuno popravljen obračun članarina, statusa članstva i donacija u Generatoru periodičkih izvješća (/reports, app/api/reports/period-summary/route.ts, lib/report-pdf.ts, components/reports-content.tsx): članarine se sada točno obračunavaju iz JSON evidencije uplata članova (members.payments) i tablice payments uz automatsku deduplikaciju uvezenih duplikata i ispravno parsiranje datuma (DD.MM.YYYY. / YYYY-MM-DD) i iznosa (npr. '16. 09. 2025.: 10€'), a statusi članova računaju se dinamički putem computeMemberStates (ispravljeni i SQL nazivi kolona za projekte, knjige, časopise i upite)."
      },
      {
        type: "novo",
        text: "Dodana evidencija ponovno aktiviranih članova (koji su ranije bili neaktivni / ispisani ili s dugom članarine) te uvedene dvije vrste izvještaja u pregled, čisti tekst, CSV i A4 Landscape PDF: „Sumarni izvještaj” (kraći i pregledniji izvršni sažetak) i „Detaljni izvještaj” (potpuni popis svih uplata, donacija, sjednica, predavanja i aktivnosti)."
      },
      {
        type: "novo",
        text: "Evidencija donacija članova Društva i povezivanje s Registrom članova (lib/mailcrawl/db.ts, app/api/admin/mailcrawl/leads/manual/route.ts, components/donations-content.tsx, lib/mailcrawl/thank-you.ts): u dijalogu „+ Upiši donatora / donaciju” dodan je odabir između „Član Društva” (s brzom tražilicom svih članova iz registra i automatskim popunjavanjem podataka) i „Osoba / Tvrtka (nije član)”. Donacije članova nose oznaku i poveznicu na karton člana (/members/[id]), omogućuju višestruke uplate istog člana bez prepisivanja prijašnjih zapisa, filtriranje po vrsti „Član Društva” te prilagođeni tekst zahvale za članove."
      },
      {
        type: "novo",
        text: "Personalizirana zahvala donatorima u modulu Donacije & Kampanje (lib/mailcrawl/thank-you.ts, app/api/admin/mailcrawl/thank-you/route.ts, components/donation-thank-you-dialog.tsx, components/donations-content.tsx): za svaku tvrtku, obrt, udrugu ili fizičku osobu s evidentiranom donacijom omogućen je gumb „Pošalji zahvalu” (i iz tablice Baza subjekata i iz Poslanih mailova & Evidencije donacija). Sustav automatski personalizira oslovljavanje i tekst prema vrsti donatora, kontakt osobi, iznosu uplate, datumu (DD/MM/YYYY) i svrsi uplate, nudi opcionalnu AI doradu (Gemini), pregled uživo u službenom HRD predlošku bez nove uplatnice, sigurno [TEST] slanje te trajnu evidenciju u mailcrawl.db (leads i sent_registry), povijesti slanja i dnevniku aktivnosti."
      },
      {
        type: "poboljsanje",
        text: "Dodatna opcija izravnog otvaranja pripreme zahvale odmah nakon ručnog upisa donacije ili evidentiranja uplate donatora, uključujući mogućnost upisa e-mail adrese za ručno unesene donatore koji prethodno nisu imali e-mail."
      }
    ]
  },
  {
    version: "v26.11.2026",
    dateLabel: "26/11/2026",
    title: "Interaktivna analitika Društva na Nadzornoj ploči i automatska aktivacija pozivnice",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Prikaz 2D HUB-3A barkoda i SEPA QR koda za donaciju te slanje uputa na e-mail iz ankete zadovoljstva (lib/inquiry-donation-email.ts, app/api/public/inquiry-feedback/[token]/route.ts, app/ocjena-istrazivanja/[token]/page.tsx): kada naručitelj na anketi zadovoljstva odabere mogućnost financijske podrške radu Društva, odmah mu se prikazuju potpuni podaci za uplatu, 2D HUB-3A barkod i SEPA QR kod te gumb „Pošalji upute i QR kod na moj e-mail”. Klikom korisnik prima kompletan službeni e-mail sa svim uputama i ugrađenim slikama kodova, a Administrator prima kratku obavijest da se to dogodilo (uz evidenciju u arhivi predmeta i statistici zadovoljstva, DB_SCHEMA_VERSION = 30, DRIZZLE_SCHEMA_VERSION = 30)."
      },
      {
        type: "novo",
        text: "Vanjski suradnici (osobe koje nisu članovi Društva) s pristupom isključivo modulu Istraživanja (lib/database.ts -> ExternalUsersDB, app/api/admin/external-users/route.ts, app/api/admin/external-users/invite/route.ts, components/external-users-manager.tsx): Administrator u Postavke -> Prava pristupa -> Vanjski suradnici (nisu članovi) može dodati vanjskog istraživača bez upisa u Registar članova, poslati mu aktivacijsku pozivnicu s postavljanjem lozinke i dodijeliti mu pristup samo dodijeljenim predmetima ili odabranim fazama (Zaprimljeno / U radu / Završeno). Vanjski suradnici se mogu birati u Istraživanjima (označeni značkom „Nije član”), primaju automatske obavijesti i imaju strogo zaključan pristup svim ostalim modulima sustava i popisu članova."
      },
      {
        type: "poboljsanje",
        text: "Nadograđena shema baze podataka (DB_SCHEMA_VERSION = 29, DRIZZLE_SCHEMA_VERSION = 29) tablicom external_users, podrškom za Smeće i povrat (TrashService.trashExternalUser), JSON izvozom backupa i Dry-Run provjerom u lib/backup.ts."
      },
      {
        type: "novo",
        text: "Automatski potpis pošiljatelja s imenom, prezimenom i funkcijom u Društvu te trenutačni fokus na početak tijela poruke (lib/utils.ts -> resolveSenderSignoff, lib/hrd-email-system.ts, components/gmail-content.tsx, components/hrd-official-email-composer-dialog.tsx, components/research-inquiries-tab.tsx): prilikom pisanja novog e-maila ili odgovora na postojeći, sustav automatski dodaje ime, prezime i aktivnu funkciju korisnika u Društvu (odnosno ulogu) iznad službenog potpisa te odmah fokusira i pozicionira kursor na početak polja za pisanje poruke."
      },
      {
        type: "novo",
        text: "Automatski arhivski e-mail na rodoslovlje@rodoslovlje.hr pri zatvaranju istraživačkog predmeta (lib/inquiry-close-email.ts, app/api/projects/inquiries/route.ts, components/inquiry-close-case-modal.tsx): pri trajnom zatvaranju predmeta u modulu Istraživanja sustav uz naručitelja i dodijeljenog istraživača automatski šalje potpuni arhivski sažetak (uključujući poduzete radnje, dokumente i rezultate) na adresu rodoslovlje@rodoslovlje.hr, uz podršku u pregledu i [TEST] simulaciji."
      },
      {
        type: "novo",
        text: "Provjera zadovoljstva korisnika za zatvorena istraživanja sa zvjezdicama 1–5, arhivom i statistikom (lib/inquiry-feedback.ts, app/api/projects/inquiries/feedback/route.ts, app/api/public/inquiry-feedback/[token]/route.ts, app/ocjena-istrazivanja/[token]/page.tsx, components/inquiry-feedback-email-modal.tsx, components/inquiry-feedback-stats.tsx): Administrator na svakom zatvorenom predmetu može naručitelju poslati zahvalni e-mail s jednokratnom poveznicom za ocjenjivanje (5 pitanja ocjenom 1–5 zvjezdica, neobavezno pitanje o mogućnosti financijske podrške radu Društva i dodatni komentar). Rezultati se trajno arhiviraju na samom predmetu te agregiraju u kartici „Zadovoljstvo korisnika” u modulu /research i u sažetku na Nadzornoj ploči."
      },
      {
        type: "poboljsanje",
        text: "Nadograđena shema baze podataka (DB_SCHEMA_VERSION = 28, DRIZZLE_SCHEMA_VERSION = 28) novom tablicom inquiry_feedback (uz pokrivenost u JSON izvozu i Dry-Run provjeri sigurnosnih kopija u lib/backup.ts) te proširena lista javnih ruta u AuthGate za /ocjena-istrazivanja/[token]."
      },
      {
        type: "novo",
        text: "Sigurnosna nadogradnja autentifikacije i sesija (lib/password-hash.ts, lib/session-auth.ts): sve lozinke se kriptiraju pomoću Node crypto.scrypt algoritma s nasumičnom soli (uz tihu nadogradnju postojećih zapisa pri prijavi), kolačić sesije (hrd_session) zaštićen je HMAC-SHA256 potpisom u HttpOnly načinu, MemberService.parseMember() više ne vraća polje lozinke prema klijentu (izlaže samo hasPassword i lastLoginAt), a administrativne rute (/api/admin/backup, /api/admin/restore) strogo provjeravaju ulogu na poslužitelju."
      },
      {
        type: "novo",
        text: "Samoposlužni oporavak zaboravljene lozinke („Zaboravili ste lozinku?” na ekranu prijave, app/api/auth/forgot-password/route.ts): član upisuje svoju e-mail adresu, dobiva vremenski ograničenu aktivacijsku poveznicu (/pozivnica/[token], vrijedi 60 minuta) bez otkrivanja postojanja računa u odgovoru i uz ograničenje broja zahtjeva."
      },
      {
        type: "novo",
        text: "Skupno slanje pozivnica i filter statusa pristupa (/members, app/api/admin/notifications/bulk-invitations/route.ts, components/bulk-invitation-dialog.tsx): u izborniku „E-mail i dopune” dodana je akcija „Skupno slanje pozivnica” (vezana na pravo member_action_posalji_pozivnicu) s brzim odabirom nepozvanih aktivnih članova, pregledom uživo i testnim slanjem, te filter „PRISTUP / POZIVNICA” (Nepozvani / Pozvani bez prijave / Aktiviran pristup)."
      },
      {
        type: "poboljsanje",
        text: "Modernizacija svih potvrda i obavijesti u aplikaciji: ugrađen globalni dijalog potvrde (<GlobalConfirmDialog /> putem confirmAction iz components/ui/confirm-dialog.tsx) i sonner toast poruke umjesto sistemskih pregledničkih alert()/confirm() prozora u svim modulima, uz ujednačavanje formata datuma putem formatDateDMY i uklanjanje neaktivnih testnih podataka iz auth-contexta."
      },
      {
        type: "poboljsanje",
        text: "Automatsko zatvaranje modalnih prozora nakon uspješnog izvršenja i odobrenja akcije uz globalni toast prikaz (app/layout.tsx -> Toaster iz sonner): slanje pozivnice, rođendanske čestitke, obavijesti o sjednici/predavanju/glasovanju, obavijesti članovima tijela, podsjetnika za članarinu, zahtjeva za dopunu podataka, službenog e-maila, Gmail odgovora i uvoza članova automatski zatvara prozor odmah po uspješnom završetku (dok testna slanja ostaju otvorena radi provjere)."
      },
      {
        type: "ispravak",
        text: "Ispravljen problem treperenja zaslona nakon postavljanja nove lozinke putem aktivacijske poveznice pozivnice: uklonjeno globalno prebacivanje isLoading stanja u AuthContextu tijekom aktivacije i postavljanja lozinke te osigurano trenutačno preusmjeravanje s /pozivnica/[token] na /."
      },
      {
        type: "novo",
        text: "Automatska prijava putem aktivacijske poveznice pozivnice i postavljanje nove lozinke bez unosa stare lozinke: klikom na poveznicu iz e-mail pozivnice (/pozivnica/[token]) član se automatski prijavljuje u Rodoslovac (app/api/auth/invite-login/route.ts), odmah dobiva ekran za postavljanje nove osobne lozinke bez upisivanja stare ili privremene lozinke (components/password-change-overlay.tsx) uz jasno i nedvosmisleno istaknuto korisničko ime (username / e-poštu) s gumbom za kopiranje, a nakon spremanja lozinke token pozivnice se trajno poništava te se član ubuduće prijavljuje svojim korisničkim imenom i novom lozinkom."
      },
      {
        type: "poboljsanje",
        text: "Nadograđena shema baze podataka (DB_SCHEMA_VERSION = 27, DRIZZLE_SCHEMA_VERSION = 27) stupcima invitation_token i invitation_token_expires_at na tablici members (uključujući skrivanje tokena u MemberService.parseMember(), povrat starijeg backupa i Dry-Run provjeru u lib/backup.ts)."
      },
      {
        type: "novo",
        text: "Potpuno nadograđena kartica grafa na Nadzornoj ploči (components/dashboard-members-chart.tsx) u cjelovitu „Analitiku Društva” s 5 interaktivnih tabova (Novi članovi, Struktura, Članarine €, Dobna struktura, Gradovi i područja istraživanja) putem SectionTabsBar i dinamičnom trakom od 4 sažetne statistike."
      },
      {
        type: "novo",
        text: "Graf prijava novih članova dobio je prekidač razdoblja (6 mj. / 12 mj. / Po godinama), izbor prikaza (Stupci / Krivulja / Kumulativno s ukupnim rastom baze), usporedbu s prošlom godinom, zlatnu liniju prosjeka, spotlight hover efekt, tamnoplavi HRD tooltip te klik na stupac za prikaz popisa točno tih upisanih članova s izravnim linkom na njihov karton."
      },
      {
        type: "novo",
        text: "Dodani pregledi Strukture članstva (prstenasti Donut graf s klikabilnom legendom), mjesečne dinamike Članarina (€ i broj uplata uz usporedbu s prethodnom godinom), Dobne strukture s prosjekom/medijanom dobi i klikom na dobnu skupinu te Top gradova (Zagreb / ostatak RH / inozemstvo) i područja rodoslovnog istraživanja."
      },
      {
        type: "novo",
        text: "Ugrađen brzi izvoz aktivnog grafa u Excel-kompatibilni CSV (UTF-8 BOM sa ;) i visoko-razlučivu PNG sliku s zaglavljem Društva i datumom."
      },
      {
        type: "ispravak",
        text: "Ispravljeno parsiranje datuma upisa (joinDate), rođenja i uplata korištenjem inspectMemberDate kako bi se ispravno uračunali i datumi u formatu DD/MM/YYYY i DD.MM.YYYY."
      }
    ]
  },
  {
    version: "v25.11.2026",
    dateLabel: "25/11/2026",
    title: "Evidencija vanjskih osoba (nisu članovi) u prisutnosti na predavanjima, druženjima i sjednicama",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "poboljsanje",
        text: "Nadzorna ploča i Registar članova (/members): aktivni članovi sada su istaknuti u zasebnoj ravnopravnoj kartici uz ukupni broj članova i broj novih u tekućem mjesecu; klik na aktivne članove vodi na /members?status=active, na tabu Članovi zadano se prikazuju aktivni članovi s brzim prekidačem „Aktivni članovi / Svi članovi”, a gumb „Očisti filtere” jasno je uokviren u nenametljivoj sivo-škriljastoj nijansi."
      },
      {
        type: "novo",
        text: "Istraživanja (/research) — dvostruka potvrda zatvaranja predmeta, trajno zaključavanje, automatske e-mail obavijesti i alat za testiranje: klikom na „Zatvori predmet” otvara se poseban dijalog (components/inquiry-close-case-modal.tsx) s obaveznom drugom potvrdom da nastavak rada više nije moguć. Po zatvaranju predmet se trajno zaključava (samo za uvid), a sustav automatski šalje službeni HRD e-mail dodijeljenom istraživaču i osobi na koju se istraživanje odnosilo s napomenom da u slučaju potrebe za izmjenom ili doradom pošalje novi upit (lib/inquiry-close-email.ts). Ugrađen je i gumb „Testiraj zatvaranje” za pregled izgleda obje poruke te sigurno slanje [TEST] e-mailova sa simulacijom bez zatvaranja predmeta."
      },
      {
        type: "poboljsanje",
        text: "Prerada e-mail obavijesti o događajima (sjednice, predavanja, rodoslovna druženja, gostovanja, radionice, izleti i glasovanja): uklonjeno dvostruko prikazivanje naziva, datuma, lokacije, predavača i potpisa u tijelu poruke; tekst je sada kratak i informativan, osnovni podaci prikazuju se jednom u sažetku, a svi detalji, prilozi i zapisnici jasno se otvaraju nakon prijave u sustav „Rodoslovac” (lib/event-email-templates.ts)."
      },
      {
        type: "poboljsanje",
        text: "Kompletan redizajn i standardizacija izbornika sekcija i kartica (Detalji, Prisutnost, Prilozi, Obavijesti, Glasanja, Obrada) kroz cijelu aplikaciju (components/ui/section-tabs.tsx i components/ui/tabs.tsx): visok kontrast u ugodnoj službenoj HRD plavoj paleti (#264E82 → #1E3A5F sa zlatno-oker #CEA369 obrubom za aktivnu karticu i bijele kartice s plavim tekstom #1E3A5F i #EFF5FB hoverom za neaktivne), ikone, jasni brojači i statusne točkice."
      },
      {
        type: "novo",
        text: "Strukturirane kartice u detaljima predmeta istraživanja (Detalji i upit, Obrada i nalazi, Prilozi, Obavijesti i e-pošta) te potpuna prilagodba svih detaljnih prikaza i modula za mobitel, tablet i laptop (mrežni prikaz 2×2 ili klizna traka sa strelicama za 6+ kartica, minimalna dodirna površina ≥ 44 px, navigacija tipkovnicom) uz novo pravilo u dokumentaciji projekta (Sekcija 10 u AGENTS.md)."
      },
      {
        type: "poboljsanje",
        text: "Crveni brojač nepročitanih e-mailova na ikoni INBOX u izborniku (bočna traka u proširenom i skupljenom prikazu, mobilna navigacija te padajući izbornik „Svi moduli”): prikazuje broj nepročitanih poruka čim ih ima (> 0), uz lagano keširanje i trenutnu sinkronizaciju pri čitanju poruka u modulu /gmail."
      },
      {
        type: "novo",
        text: "Administratorski brojač veličine baza, slika i zauzeća prostora po modulima (/settings i /api/admin/storage-stats): prikazuje stvarnu veličinu na disku za sve tri odvojene SQLite baze (app.db, mailcrawl.db, company_scraper.db uključujući WAL), veličinu slika u uploads/ i ugrađenih Base64 slika u bazi, veličinu dokumenata i privitaka te pregled zauzeća po svakom pojedinom modulu Rodoslovca s pojedinačnim tablicama i popisom najvećih datoteka."
      },
      {
        type: "novo",
        text: "Dodavanje osoba koje nisu članovi društva i nisu u bazi u evidenciju prisutnosti na predavanjima, rodoslovnim druženjima i sjednicama: u tabu Prisutnost omogućen je unos vanjskih sudionika (ime i prezime uz opcionalnu napomenu/ustanovu), kao i brzo dodavanje izravno iz trake za pretraživanje članova."
      },
      {
        type: "poboljsanje",
        text: "Jasno vizualno razlikovanje u sučelju, na karticama, u A4 PDF izvještajima i u Ljetopisu: sve vanjske osobe označene su ljubičastom bojom i oznakom „Nije član” (nasuprot zlatno-oker oznakama članova), ubrajaju se u ukupan broj prisutnih i prikazuju u vlastitim ljubičastim redovima službenih PDF izvještaja (lib/event-pdf.ts)."
      },
      {
        type: "poboljsanje",
        text: "Nadograđena shema baze podataka (DB_SCHEMA_VERSION = 26, DRIZZLE_SCHEMA_VERSION = 26) novim stupcima external_attendees na tablicama lectures i meetings, uključujući automatski povrat starijih backupa i Dry-Run provjeru."
      }
    ]
  },
  {
    version: "v24.11.2026",
    dateLabel: "24/11/2026",
    title: "Ovlasti dodijeljenog istraživača, izravni prijelaz iz Gmaila u Istraživanja i standardizacija akcijskih gumba",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "poboljsanje",
        text: "Izravno preusmjeravanje iz Gmaila u otvoreni predmet u Istraživanjima: klikom na gumb „U istraživanje” (ili „U istraživanju (#id)” te na značku predmeta u popisu e-pošte) poruka se po pravilima prebacuje u Istraživanja i korisnika odmah preusmjerava na /research s automatski otvorenim detaljima tog predmeta za dodjelu, privitke, zabilješke i slanje e-pošte."
      },
      {
        type: "novo",
        text: "Ovlasti dodijeljenog istraživača u modulu Istraživanja (/research) i u Gmailu: član kojem je predmet dodijeljen automatski dobiva pravo pregleda svojih dodijeljenih predmeta (označeni značkom „Moj predmet” i filtrom „Moji predmeti”, uz brojač na Nadzornoj ploči), može učitati privitke više formata (PDF, Word, Excel, PowerPoint, ODT, TXT, CSV, GEDCOM, slike, ZIP) povlačenjem ili odabirom s trenutnim spremanjem u bazu, uređivati sve zabilješke, poduzete radnje, rezultate i odgovore u kronologiji te samostalno zatvoriti i ponovno otvoriti predmet."
      },
      {
        type: "poboljsanje",
        text: "Poslužiteljska zaštita i evidencija za Istraživanja (/api/projects/inquiries i /api/meetings/upload): provjera stvarnih ovlasti putem baze podataka, zaštita od neovlaštenog preuzimanja ili brisanja tuđih predmeta te automatsko bilježenje učitanih privitaka, zatvaranja i ponovnog otvaranja predmeta u dnevnik rada (activity_logs)."
      },
      {
        type: "poboljsanje",
        text: "Uočljiviji gumb „Zatvori predmet” i jasno razlikovanje radnji: zaključivanje predmeta istaknuto je smaragdno zelenom bojom u objedinjenoj gornjoj traci predmeta i u fiksiranom podnožju dijaloga, dok gumb za zatvaranje samog dijaloga nosi nedvosmislen naziv „Zatvori prozor”."
      },
      {
        type: "poboljsanje",
        text: "Standardizacija položaja, redoslijeda i visokog kontrasta akcijskih gumba kroz cijelu aplikaciju (Spremi/Snimi, Zatvori predmet/Završi, Zatvori prozor/Odustani, Obriši): uveden zajednički sustav (components/ui/action-bar.tsx) s fiksnim podnožjem u svim modalima i na ekranu kartona člana (/members/[id]) te dodana Sekcija 9 u pravila projekta (AGENTS.md)."
      }
    ]
  },
  {
    version: "v23.11.2026",
    dateLabel: "23/11/2026",
    title: "Privitci datoteka u e-mail obavijestima članovima tijela Društva",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Dodana mogućnost prilaganja datoteka (attachmenta) kod slanja e-mail obavijesti svim članovima tijela Društva (Izvršni odbor, Nadzorni odbor, Sud časti): u dijalogu obavijesti podržan je odabir više datoteka klikom ili povlačenjem (drag-and-drop) za PDF, Word, Excel, PowerPoint, ODT, TXT, CSV, slike i ZIP arhive (do 10 datoteka, maks. 15 MB po datoteci i 20 MB ukupno)."
      },
      {
        type: "novo",
        text: "Priložene datoteke šalju se uz testni e-mail i uz stvarno skupno slanje (uz očuvanje ugrađenog HRD logotipa u potpisu), prikazuju se u živom HTML pregledu e-maila i u bloku „Podaci o obavijesti”, a trajno se pohranjuju u UPLOAD_FOLDER te u novi stupac board_announcements.attachments (uz podršku u Povijesti slanja za pregled, preuzimanje pod izvornim imenom i ponovno korištenje putem gumba „Kopiraj u novu”)."
      },
      {
        type: "poboljsanje",
        text: "Nadograđena shema baze podataka (DB_SCHEMA_VERSION = 25, DRIZZLE_SCHEMA_VERSION = 25), automatski povrat starijih backupa (restoreDatabase), Dry-Run provjera sigurnosne kopije (provjera stupca board_announcements.attachments i referentnih datoteka u uploads/) te pojačano posluživanje privitaka u /api/uploads/[filename] uz Content-Disposition preuzimanje."
      }
    ]
  },
  {
    version: "v21.11.2026",
    dateLabel: "21/11/2026",
    title: "Ubrzani modul Donacije i kampanje (Serper.dev, Tavily, Firecrawl, skupno slanje), brojač poslanih mailova uživo i Ljetopis društva",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Podrška za Tavily Search (1.000 besplatnih kredita mjesečno) i Firecrawl (1.000 besplatnih kredita mjesečno) kao pametna kaskada u modulu Donacije i kampanje: pretraga koristi Serper.dev → Tavily Search → besplatni paralelni web, dok Firecrawl automatski čita samo JS/Wix/anti-bot blokirane stranice (maks. 2 paralelna zahtjeva, maks. 1 kredit po stranici) uz gumbe za testiranje u Postavkama kampanje."
      },
      {
        type: "novo",
        text: "Podrška za Serper.dev Google Search & Places API u modulu Donacije i kampanje (/admin/donations): brzo pronalaženje službenih web-stranica tvrtki i obrta, paralelni crawler (do 6 stranica istovremeno, jednokratno parsiranje HTML-a, brza provjera podstranica) te DNS/MX provjera domene prikupljenih e-mail adresa."
      },
      {
        type: "poboljsanje",
        text: "Ubrzano generiranje pojmova i pretraga kontakata: novi trenutni način „Brzi katalog (0 s)” uz 120+ pojmova u 10 niša i 60 hrvatskih gradova, odabir pripreme teksta u serijskoj pretrazi (Samo adrese, Brzi predložak ili Gemini AI paralelno), gumb „Zaustavi pretragu” uz prikaz napretka, višelinijski unos do 50 URL-ova odjednom te premještanje sporijeg Croatia.biz kataloga u opcijski izvor."
      },
      {
        type: "novo",
        text: "Skupno slanje donacijskih zamolbi i podsjetnika s anti-spam zaštitom: višestruki odabir i brzi odabir (Prvih 10 / 25 / 50 / Spremni nacrti), pregled prije slanja (Preflight) s obveznim testnim uzorkom, zadani sigurni razmak od 3,5 s (+ jitter), dnevni limit (150/dan), pooled SMTP konekcija, automatsko zaustavljanje nakon 3 uzastopne greške, Excel/CSV uvoz (Uvoz Excel/CSV), .xlsx izvoz i trajna lista odjava (Ne kontaktirati)."
      },
      {
        type: "novo",
        text: "Brojač poslanih mailova uživo (Poslano: X / Y) na svim mjestima u aplikaciji gdje se šalje više e-mailova odjednom: skupno slanje i podsjetnici u Donacijama, priprema nacrta, skupni podsjetnici za članarinu, zahtjevi za dopunu podataka, obavijesti tijelima društva, pozivi na sjednice i predavanja te pozivi za e-glasovanje — uz traku napretka, postotak, trenutnog primatelja, procijenjeno preostalo vrijeme i gumb za zaustavljanje."
      },
      {
        type: "ispravak",
        text: "Ispravljeno ponovno slanje iz registra poslanih mailova (/sent-registry/[id]/resend), renderiranje objekata u povijesti slanja, dodana administratorska zaštita na sve /api/admin/mailcrawl/* rute, uklonjen globalni TLS override i objedinjene postavke donacija između kartice Postavke i modula Donacije."
      },
      {
        type: "poboljsanje",
        text: "Redizajniran modul Ljetopis društva (/chronicle) kao poslužiteljski generator provjerenih podataka u pripovjednom (kroničarskom) stilu za bilo koje odabrano razdoblje (tekuća godina, prethodna godina, zadnjih 12 mjeseci, pojedinačna godina, prilagođeni raspon datuma ili cjelokupna povijest)."
      },
      {
        type: "novo",
        text: "Sjedinjeni provjereni izvori iz baze app.db uz zaštitu privatnosti: sjednice i skupštine, predavanja i gradovi gostovanja, projekti, godišnji sažeci upisa novih članova, mandati tijela Društva, In memoriam, rodoslovni upiti, prirast knjižnice po datumu unosa (created_at), prikupljanje građe u Arhivu, e-glasovanja i obavijesti tijelima — bez uplatnica, OIB-a i privatnih kontakata, uz navođenje izvora (sourceRef) uz svaki zapis."
      },
      {
        type: "novo",
        text: "Dodani namjenski prilozi i izvozi za buduću spomenicu i monografiju: Uvodni pripovjedni sažetak razdoblja, pregled po godinama i tematskim cjelinama, tablice Tijela i mandata, Popis predavanja, Novoupisani i Počasni članovi, In memoriam, Kazalo spomenutih osoba, izvoz knjižnog PDF-a s ugrađenim hrvatskim TrueType fontovima (/api/chronicle/pdf), Word (.doc) rukopis za lektora te čisti tekst (.txt)."
      }
    ]
  },
  {
    version: "v20.11.2026",
    dateLabel: "20/11/2026",
    title: "Zabrana kontakta (Ne kontaktirati), Arhiv, obavijesti tijelima i testiranje backupa",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "poboljsanje",
        text: "Jednokratne poveznice za dopunu podataka člana (strogi 1 pristup) i automatsko čišćenje iskorištenih tokena: svaki novo poslani e-mail za dopunu podataka generira novu poveznicu ograničenu isključivo na jedan (1) pristup (uz obaveznu istaknutu napomenu u e-mailu i na obrascu), blokira svaki ponovljeni pristup ili izmjenu nakon upotrebe/predaje (HTTP 410 + zapis u Dnevnik rada), automatski briše data_form_token svih članova koji su već predali podatke (uz očuvanje datuma predaje u evidenciji), dok neiskorištene poveznice članova koji još nisu predali podatke ostaju važeće sve do predaje."
      },
      {
        type: "poboljsanje",
        text: "Postavljen službeni HRD favicon i ikone aplikacije s grbom društva (višerezolucijski favicon.ico, PNG 16×16 / 32×32 / 192×192 / 512×512, SVG, Apple Touch Icon i PWA manifest) usklađene s paletom sustava (#FBF9F6 / #CEA369 / #1B2B36)."
      },
      {
        type: "novo",
        text: "Dodana opcija „Ne kontaktirati” na izričit zahtjev člana (stupci do_not_contact, do_not_contact_date i do_not_contact_note u app.db): kada je označena u kartonu člana (/members/[id] ili u skočnom prikazu), sustav u potpunosti blokira slanje svih e-mailova (pozivnica, podsjetnika za plaćanje, zamolbi za dopunu podataka, rođendanskih čestitki, obavijesti tijelima društva, sjednica/predavanja, glasovanja, ručnih poruka, Gmaila, istraživanja i kampanja donacija) na klijentskoj i poslužiteljskoj razini (lib/do-not-contact.ts). U tablici članova, kartonu, modulu Arhiv (/archive), Nadzornoj ploči i PDF ispisu jasno je istaknuta crvena napomena da je član na izričitu napomenu zatražio da ga se ne kontaktira te su uklonjeni klikabilni mailto/tel linkovi i akcijski gumbi."
      },
      {
        type: "poboljsanje",
        text: "Puna dvosmjerna povezanost između modula Arhiv (/archive) i kartona detalja člana (/members/[id]): podaci dopunjeni putem gumba „DOPUNI PODATKE” u Arhivu trenutno osvježavaju i memoriju popisa članova (bez predmemorije na /api/members), a u kartonu detalja člana sada se izravno prikazuje i povezani status iz Arhiva (Kontaktiran Da/Ne, Kada je kontaktiran, Rezultat kontakta i Napomena za preuzimanje građe)."
      },
      {
        type: "novo",
        text: "Aktiviran modul Arhiv (/archive) i nova tablica archive_member_contacts u bazi app.db: donosi inline popis svih članova društva (uključujući i preminule radi kontakta s obitelji/nasljednicima) s ograničenim prikazom podataka (samo ime, prezime i kontakt podaci, bez poveznice na karton s imena člana), uz inline uređivanje polja Kontaktiran (Da/Ne), Kada je kontaktiran (DD/MM/YYYY), Rezultat kontakta (Građa dogovorena, Građa preuzeta, itd.) i slobodnu Napomenu tko i kada preuzima građu, brze KPI filtre, CSV izvoz, gumb „DOPUNI PODATKE” za skočni unos isključivo sekcija Osobni podaci i rođenje te Kontakt i prebivalište (SPREMI I ZATVORI), provjeru prava pristupa na klijentu i API-ju te potpunu pokrivenost u backupu i Dry-Run simulaciji."
      },
      {
        type: "novo",
        text: "Slanje unificiranih e-mail obavijesti isključivo trenutnom sastavu tijela društva (/api/board/announcement): s Nadzorne ploče (Oglasna ploča odbora i brzi prečaci), kartice „Odbor i Povijest funkcija” u Članovima te iz modula Sjednice omogućeno je pisanje i slanje važnih informacija svim aktivnim nositeljima funkcija u društvu uz unificirano HRD zaglavlje (#1E3A5F / #D97706), službeni potpis, jasno istaknuto tko je i s kojom dužnosti podijelio obavijest, pregled HTML izgleda uživo, opciju slanja testnog e-maila te automatsku evidenciju u Dnevnik rada."
      },
      {
        type: "novo",
        text: "Trajna arhiva i povijest poslanih obavijesti članovima tijela Društva (nova tablica board_announcements u app.db): svaka poslana obavijest trajno sprema tko ju je poslao, datum i vrijeme slanja (DD/MM/YYYY HH:mm), predmet, puni tekst poruke, HTML pregled te poimenični popis primatelja s e-mail adresom, funkcijom i statusom dostave. Povijest je vidljiva u novoj kartici „Povijest slanja” unutar dijaloga obavijesti, na Nadzornoj ploči, u Sjednicama te izravno na kartici „Ustroj i funkcije u društvu” (uklj. prikaz ranijih slanja iz activity_logs i pokrivenost u backupu/Dry-Runu)."
      },
      {
        type: "novo",
        text: "Redizajnirani kartični sustav „Pristup aplikaciji” i ovlast za „Obavijest članovima tijela”: u kartonu člana (/members/[id]) i u Postavkama sustava (/settings) uvedeno je jedinstveno kartično sučelje s opisima svih 20 modula u 4 logičke cjeline, brzim gumbima („Samo pregled”, „Odobri sve”, „Zabrani sve”) te 10 pojedinačnih alata/akcija uključujući novu ovlast „Obavijest članovima tijela” (provjeravanu na klijentu i API-ju). Ujedno je omogućeno pojedinačno dodjeljivanje Izvješća, Logova i Ljetopisa bilo kojem članu kroz bočni izbornik, gornju traku i Ctrl+K pretragu."
      },
      {
        type: "poboljsanje",
        text: "Nadograđen sustav sigurnosnih kopija, povrata (Restore) i Dry-Run simulacije (/api/settings/backup/simulate, /api/admin/backup): paketiranje koristi centralne putanje odvojenih baza (app.db, mailcrawl.db, company_scraper.db) iz lib/db-path.ts, Dry-Run provjerava odvojenost baza, integritet sve 3 baze, kritične stupce sheme, tablicu company_scraper_checkpoints i privitke autorskih prava knjižnice, JSON izvoz sada uključuje i trash_items te company_scraper_checkpoints, a restoreDatabase automatski nadopunjuje sve novije stupce i tablice."
      },
      {
        type: "poboljsanje",
        text: "Trajno dokumentirana pravila rada, paleta boja (UI, e-mail i PDF), poslovna pravila te obvezne provjere backupa, odvojenosti baza i prava pristupa za svaku buduću funkcionalnost u datoteci AGENTS.md."
      },
      {
        type: "poboljsanje",
        text: "Ažuriran službeni predložak e-mail obavijesti članovima tijela Društva (Izvršnog odbora, Nadzornog odbora i Suda časti) s naslovom „Obavijest o poruci poslanoj putem sustava Rodoslovac”, istaknutim umetnutim tekstom poruke, blokom „Podaci o obavijesti:” (Pošiljatelj, Datum i vrijeme slanja) te standardiziranim zaglavljem i potpisom."
      },
      {
        type: "ispravak",
        text: "Ispravljena greška pri otvaranju detaljnog kartona člana (/members/[id]): React.useMemo za prava pristupa premješten je prije ranog uvjetnog povratka komponente čime je uklonjeno rušenje prikaza člana (React Rules of Hooks)."
      }
    ]
  },
  {
    version: "v19.11.2026",
    dateLabel: "19/11/2026",
    title: "Kronološko praćenje odgovora u istraživanjima, brzi podsjetnik za članarinu i ugrađeni TrueType fontovi u PDF-u",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Kronološki tijek i evidencija odgovora na provjeru statusa u modulu Upiti i istraživanja: kod poslanih e-mailova za provjeru statusa predmeta (i putem gumba „Evidentiraj odgovor osobe”) sada je moguće unijeti datum odgovora osobe i detaljno opravdanje zašto je predmet još otvoren, uz cjeloviti kronološki prikaz od zaprimanja upita, dodjele istraživaču i svih poslanih mailova do zaprimljenih odgovora te pregledne oznake na karticama upita."
      },
      {
        type: "novo",
        text: "Brza ikona za slanje podsjetnika za plaćanje u Registru članova: u tabličnom i mobilnom prikazu popisa članova dodana je ikona (€) za otvaranje pojedinačnog dijaloga podsjetnika za plaćanje, koja se prikazuje isključivo članovima s upisanom e-mail adresom koji imaju evidentiran dug ili su ispisani (osim preminulih), uz ispravan prikaz statusa i datuma zadnje uplate."
      },
      {
        type: "poboljsanje",
        text: "Automatsko sakrivanje oznake i ikone podsjetnika nakon evidentirane uplate u Registru članova: kada je nakon slanja podsjetnika evidentirana nova uplata ili je podmirena članarina za tekuće/posljednje razdoblje, u pregledu svih članova više se ne prikazuju oznaka poslanog podsjetnika ni ikona (€) za slanje podsjetnika (ikona ostaje vidljiva samo kod članova u statusu DUG ili ISPISAN), dok u detaljima pojedinog člana ostaje trajna evidencija kada je podsjetnik poslan."
      },
      {
        type: "poboljsanje",
        text: "Pojedinačna oznaka za dopunu podataka u Registru članova: umjesto ikone za pozivnicu u retku člana (i na mobilnim karticama) sada se svim članovima s upisanom e-mail adresom koji imaju nepotpun profil (uključujući ispisane i neaktivne, isključujući samo umrle) prikazuje oznaka s brojem polja koja nedostaju (FileText + broj), klikom na koju se otvara dijalog za pojedinačno slanje linka i PDF kartona za dopunu podataka, dok je skupna opcija slanja u izborniku „E-mail i dopune” zadržana nepromijenjena i također uključuje sve osim umrlih."
      },
      {
        type: "poboljsanje",
        text: "Razdvojeni moduli „Projekti” (/projects) i „Istraživanja” (/research): Projekti i Upiti/istraživanja sada su odvojeni u dvije samostalne stavke u bočnom izborniku, vršnoj navigaciji, brzom pretraživanju (Ctrl+K), brzim prečacima Nadzorne ploče i zaštiti ruta (ProtectedRoute) s neovisnim pravima pristupa, dok stare poveznice (/projects?tab=inquiries) automatski preusmjeravaju na /research."
      },
      {
        type: "poboljsanje",
        text: "Sveobuhvatno ubrzanje pokretanja i rada aplikacije uz povećanu sigurnost: slike postavki (logo, uplatnica, QR barkod) sada se poslužuju putem ETag-keširanog resursa /api/settings/asset umjesto u 777 KB JSON-u na svakom osvježavanju; javne postavke (/api/settings?scope=lite) više ne izlažu lozinke ni pristupne ključeve pregledniku; uveden je mikro-endpoint /api/system/status (~150 B) i /api/auth/me; globalni konteksti (Knjižnica, Projekti, Adresar, Linkovi, Sjednice, Predavanja, Dnevnik aktivnosti, Članovi) učitavaju se tek nakon prijave i po potrebi na ruti ili otvaranju Ctrl+K pretrage; uklonjen je blokirajući ekran pri provjeri anketa uz deduplikaciju poziva /api/polls; sažetak Nadzorne ploče učitava lokalnu bazu odmah a Gmail asinkrono s 2-minutnim kešom; uvedeni su SQLite WAL/busy_timeout/NORMAL/cache pragme, 13 novih indeksa baze, jednokratne migracije (PRAGMA user_version) i dinamičko učitavanje grafikona."
      },
      {
        type: "ispravak",
        text: "Ispravljen prikaz hrvatskih znakova (č, ć, ž, š, đ, Č, Ć, Ž, Š, Đ) i prijelom riječi u svim PDF dokumentima (izvješća, sjednice/predavanja i evidencijski list člana): umjesto neugrađenog standardnog Helvetica fonta koji je u pojedinim preglednicima lomio i krivo širio hrvatske znakove, u sve generirane PDF-ove sada se ugrađuju TrueType fontovi s točnim tablicama širina glifova, /ToUnicode CMap tablicom, NFC normalizacijom i ispravnim čišćenjem slova đ/Đ u nazivima PDF datoteka."
      }
    ]
  },
  {
    version: "v18.11.2026",
    dateLabel: "18/11/2026",
    title: "Sustav zaštite podataka „Smeće” (Trash), potpuna evidencija brisanja i Undelete povrat",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Globalno „Smeće” (Trash / Recycle Bin) na ruti /trash dostupno isključivo Administratoru: svaka stavka koju bilo koji korisnik (administrator, moderator ili član) obriše u sustavu više se ne briše nepovratno, nego se premješta u tablicu trash_items s potpunom snimkom zapisa, povezanih tablica (prisutnost, glasovi, uplate, kontakti knjižnica) te podatkom tko je i kada izvršio brisanje."
      },
      {
        type: "novo",
        text: "Potpuna pokrivenost svih modula i podstavki: članovi (i skupno čišćenje uplata), predavanja/događaji, sjednice (i točke dnevnog reda), projekti (zapisi i doprinositelji), upiti i istraživanja, knjige i časopisi knjižnice, vanjske knjižnice i dnevnici kontakata, adresar, korisni linkovi, glasovanja/ankete, prilozi i dokumenti, trezor lozinki, Mailcrawl donacijski kontakti, osobni zadaci (To-Do), Google Drive datoteke/mape te Inbox e-mail poruke i Gmail predlošci."
      },
      {
        type: "novo",
        text: "Mogućnost povratka (Undelete) jednim klikom za Administratora: u modulu Smeće administrator može filtrirati obrisane stavke po vrsti, korisniku ili pretrazi, pregledati cjelovite pohranjene podatke (Detalji) te jednim klikom vratiti bilo koju obrisanu stavku natrag u aktivnu bazu (uključujući i Google Drive / Gmail povrat)."
      },
      {
        type: "poboljsanje",
        text: "Sigurnosno ograničenje prikaza smeća u INBOX-u (Gmail) i automatska sinkronizacija identiteta korisnika: mapa „Smeće” u Gmail sučelju i pripadajući API zahtjevi ograničeni su isključivo na administratora, a podaci o aktivnom korisniku automatski se prenose u svakom API zahtjevu radi pouzdane revizijske evidencije."
      },
      {
        type: "ispravak",
        text: "Ispravljeno sortiranje, pretraga i prikaz statusa članova nakon uređivanja podataka (npr. Paula br. 010): članovi bez evidentiranih uplata više ne prelaze automatski u status 'Ispisan/a' samo zbog upisanog povijesnog datuma učlanjenja te ostaju poredani po svom broju matice/prijavnice na pripadajućim stranicama (kao i u Excel izvozu). Proširena je pretraga po broju matice/prijavnice i ispravljeno parsiranje uvezenih datuma uplata (npr. '12. 06. 2025.: 10€') te prikaz datuma rođenja i upisa u kartonu člana."
      },
      {
        type: "novo",
        text: "Zaštita od dvostrukog unosa članova i brzi pregled postojećih duplikata: prilikom dodavanja ili izmjene člana sustav automatski provjerava podudaranja po imenu i prezimenu (uključujući zamijenjeni redoslijed riječi), e-mailu, OIB-u te broju matice/prijavnice i prikazuje upozorenje uz popis pronađenih zapisa te traži izričitu potvrdu da nije riječ o duplikatu. U Registar članova dodan je i brzi filter gumb 'DUPLIKATI' za trenutni pronalazak i rješavanje postojećih duplih zapisa."
      },
      {
        type: "novo",
        text: "Način održavanja / Ažuriranje sustava (Samo za administratora): u Postavkama (kartica Opće) dodana je administratorska opcija zaključavanja cijele aplikacije za sve korisnike osim administratora. Kada je opcija uključena, svim ostalim prijavljenim ili neprijavljenim korisnicima (uključujući ekran prijave i online formu za dopunu podataka) aplikacija je blokirana uz jasnu obavijest „Sustav se trenutno ažurira i nije mu moguće pristupiti. Kontaktirajte administratora.”, dok administrator normalno koristi sustav uz stalnu gornju traku s brzim gumbom za isključivanje."
      },
      {
        type: "ispravak",
        text: "Otklonjen pozadinski refresh i gubitak upisanih podataka prilikom uređivanja člana: periodička sinkronizacija postavki više ne stvara nepotrebne nove reference kada se podaci nisu promijenili, izračun članova ovisi isključivo o pragovima članarine, a karton člana (/members/[id] i modalni prozor) više nikada ne poništava aktivno uređivanje ni unesena polja."
      },
      {
        type: "novo",
        text: "Kontrola nespremljenih promjena pri prelasku na drugi modul: ako je uređivanje kartona člana (ili unos uplate/funkcije) u tijeku, sustav presreće odlazak na drugi modul u izborniku, klik na gumb Natrag i zatvaranje kartice te prikazuje upozorenje s mogućnošću direktnog spremanja, nastavka uređivanja ili odbacivanja izmjena."
      },
      {
        type: "novo",
        text: "Pojedinačne ovlasti nad alatima u modulu Članovi: dodana je zasebna cjelina s 9 pojedinačno odobrivih funkcija (Zatraži dopunu, Pošalji pozivnicu, Pošalji rođendanske čestitke, Duplikati, Krivi datumi, Čišćenje datuma i uplata, Dopuna podataka, Uvezi članove, Obavijesti za plaćanje) u kartonu člana i u Postavkama → Prava pristupa i Ovlasti, dok Administrator uvijek ima potpuna prava na sve."
      },
      {
        type: "novo",
        text: "Sigurnosna kontrola neaktivnosti Administratora: u Postavkama → Sigurnost i Kontinuitet dodana je opcija definiranja praga u danima; ako se Administrator ne prijavi u sustav zadani broj dana, sustav automatski šalje e-mail s administratorskim pristupnim podacima (korisničko ime i lozinka) svim aktivnim članovima tijela društva."
      },
      {
        type: "poboljsanje",
        text: "Potpuno restrukturiranje modula Postavke (/settings): sve administrativne opcije sada su pregledno objedinjene na jednom mjestu u 9 logičkih cjelina (Sustav i Upravljanje s Oglasnom pločom i brzim alatima baze, Članstvo/Sjednice/Projekti, Prava pristupa i Ovlasti s izravnim uređivanjem, E-mail i Predlošci bez dupliranja, Donacije/HUB-3A/AI, Google Workspace, Sigurnosna kopija i Povrat, Sigurnost i Kontinuitet te Trezor lozinki)."
      },
      {
        type: "novo",
        text: "Globalna brza tražilica (Ctrl+K / povećalo) i čisto zaglavlje bez dupliciranja: umjesto ponavljanja svih 18 poveznica u gornjoj traci na računalu, zaglavlje sada prikazuje trenutno aktivni modul, brzu pretragu kroz sve članove, sjednice, predavanja, knjižnicu, projekte i module, najčešće prečace i padajući izbornik „Svi moduli”, dok se lijeva bočna traka na računalu može skupiti jednim klikom za više prostora kod rada s tablicama."
      },
      {
        type: "poboljsanje",
        text: "Optimizacija za mobitel i tablet: uklonjeno je fiksno podnožje s mobilnog zaslona (linkovi na Priručnik i Changelog premješteni su u mobilni izbornik „Više”), na kartonu člana dodani su mobilni izbornik „Akcije” (PDF karton, Zatraži dopunu, Pozivnica, Ispiši) i fiksna donja traka „Odustani / Spremi izmjene” tijekom uređivanja, a Knjižnica i Smeće dobili su pregledne mobilne kartice bez potrebe za vodoravnim klizanjem."
      },
      {
        type: "poboljsanje",
        text: "Ubrzanje aplikacije i preglednija alatna traka: odgođeno učitavanje teških modula (Knjižnica, Projekti, Adresar, Linkovi) i lagani početni dohvat dnevnika rada znatno ubrzavaju otvaranje na računalu i mobitelu, pretrage u Registru članova i Knjižnici koriste React useDeferredValue za glatko tipkanje, gumbi u Registru članova grupirani su u padajuće izbornike „E-mail i dopune” i „Alati baze”, a zaštita nespremljenih promjena (UnsavedChangesGuard) proširena je na Sjednice, Projekte i Knjižnicu."
      },
      {
        type: "ispravak",
        text: "Usklađena poslužiteljska (API) provjera pojedinačnih ovlasti u /api/members tako da članovi s odobrenim pravom za „Krivi datumi” ili „Čišćenje datuma i uplata” mogu i spremiti skupne izmjene bez ograničenja isključivo na administratorsku ulogu."
      },
      {
        type: "ispravak",
        text: "Ispravljen unos polja „Datum upisa u društvo” (te datuma rođenja, smrti i ispisa) u pravi datumski unos formata DD/MM/YYYY: u dijalogu novog člana, kartonu člana i online formi za dopunu podataka polje više nije običan slobodni tekst nego automatski formatirani datumski unos (znamenke + kalendar s odabirom) uz provjeru valjanosti kalendarskog datuma i normalizaciju pri spremanju u bazu."
      }
    ]
  },
  {
    version: "v16.11.2026",
    dateLabel: "16/11/2026",
    title: "Prošireni i logički presloženi podaci člana uz punu širinu prikaza",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Dodana opcija slanja e-maila za provjeru statusa u Upitima i istraživanjima: za predmete koji su dodijeljeni istraživaču, a još nisu završeni, omogućen je novi predložak s toplim tekstom upita podnositelju (podsjetnik da su kontaktirani od strane predloženog istraživača, upit o tijeku komunikacije i molba za javljanje ako su odustali radi urednog zatvaranja predmeta), uz zadržavanje standardiziranog HRD izgleda, donacijskog bloka, potpisa, testnog slanja i evidencije u INBOX-u."
      },
      {
        type: "novo",
        text: "Određivanje godine članarine kod uplata članova (unaprijed/unatrag): u kartonu člana dodana je opcija 'Za godinu (članarina)' prilikom unosa ili uređivanja uplate, kao i prikaz u tablici 'Povijest uplata' i Excel izvozu. Ako je godina određena (npr. uplata u 2024. za 2025. godinu), status članstva računa se prema odabranoj godini pokrića, dok sve postojeće ranije evidentirane uplate ostaju nepromijenjene."
      },
      {
        type: "ispravak",
        text: "Ispravak greške u Izvješćima (/reports): izdvojeni su podaci o promjenama (CHANGELOG_DATA) iz klijentske komponente u zajednički modul lib/changelog-data.ts, čime je otklonjena greška 'CHANGELOG_DATA.filter is not a function' prilikom generiranja periodičkog izvješća na poslužitelju."
      },
      {
        type: "novo",
        text: "HRD standardizirani vizualni identitet i jedinstveni HTML sustav za e-mail komunikaciju: implementirana je službena HRD paleta boja (#1E3A5F Institucionalna tamnoplava, #7C2D12 Tamna terakota, #D97706 Zlatno-narančasta, #1F2937 Grafitna, #1F77C5 Plava poveznica, #FFFFFF Bijela, #F8FAFC Svijetlosiva, #FEFCE8 Svijetla krem, #E2E8F0 Svijetlosiva za rubove), zajedničko zaglavlje (#1E3A5F s linijom #D97706 bez logotipa u zaglavlju), automatski službeni potpis u podnožju te pregled predloška prije slanja i slanje testnog e-maila na mail administratora ili drugi mail u svim e-mail modulima."
      },
      {
        type: "poboljsanje",
        text: "Prošireno Izvješće o radu Društva (/reports) i kompletirane post-restore migracije Backupa: u izvješće (ekran, tekst za zapisnik i A4 PDF) dodan je pregled prikupljenih podataka članova putem online forme, statistika popunjenosti matične knjige, pregled projekata, upita, knjižnice i glasovanja te automatski ispis svih promjena napravljenih u aplikaciji (Changelog) u traženom razdoblju."
      },
      {
        type: "novo",
        text: "Personalizirana online forma za samostalnu dopunu podataka člana (/dopuna-podataka/[token]), praćenje statusa i prikaz u 'Što je novo': svakom odabranom članu šalje se jedinstveni link u e-mailu (uz PDF karton). Član bez prijave dopunjuje svoja polja koja nedostaju (Osobni podaci i rođenje, Kontakt i prebivalište, Zanimanje/vještine/rodoslovna istraživanja te Datum upisa u društvo), podaci se automatski upisuju u bazu, a sustav evidentira kada je forma poslana, pogledana i predana te to prikazuje pri prijavi u prozoru 'Što je novo u društvu?'."
      },
      {
        type: "poboljsanje",
        text: "Intuitivnije slanje zamolbe za dopunu podataka: gumb 'Dopuna podataka (Link + PDF)' dodan je izravno u alatnu traku Registra članova (povezan s označenim članovima) i kao gumb 'Zatraži dopunu' u fiksno zaglavlje kartona člana."
      },
      {
        type: "novo",
        text: "PDF evidencijski list člana i slanje personaliziranih e-mailova za dopunu podataka: u zaglavlju kartona člana dodan je gumb 'PDF karton' za preuzimanje evidencijskog lista, a u Postavkama administratora (pod E-mail predlošci) omogućen je odabir članova kojima se šalje personalizirani e-mail s točnim popisom polja koja pojedinom članu nedostaju i njegovim PDF kartonom u privitku."
      },
      {
        type: "poboljsanje",
        text: "Fiksno zaglavlje u kartonu člana i ujednačen format datuma rođenja: naslovni dio kartona člana (ime, status, pozivnica, PDF karton, ispiši i uredi) sada je trajno pričvršćen na vrhu ekrana dok se ostatak kartona skrola, a polje Datum rođenja koristi isti kalendarski unos i format DD/MM/YYYY kao i Datum upisa u društvo."
      },
      {
        type: "ispravak",
        text: "Poboljšan kontrast i čitljivost upisanih podataka u poljima za pregled (Input i Textarea): uklonjeno je posvjetljivanje teksta (opacity-50) u načinu samo za čitanje kako bi svi upisani podaci o članu i u ostalim modulima bili potpuno tamni i jasno vidljivi."
      },
      {
        type: "novo",
        text: "Dodana nova polja u evidenciju člana: Djevojačko prezime, OIB, Mjesto rođenja, Zemlja rođenja, Telefon (fiksni uz postojeći Mobitel), Zvanje i zanimanje, Radno iskustvo, Hobi/vještine i znanja, Strani jezici te vidljivo i uređivo polje Lokacije i prezimena koja istražuje."
      },
      {
        type: "poboljsanje",
        text: "Logički presložen karton člana i obrazac za upis novog člana u 4 jasne cjeline (Osobni podaci i rođenje, Kontakt i prebivalište, Zanimanje/vještine/rodoslovna istraživanja, Matični podaci i posebni statusi) uz iskorištenu punu širinu ekrana."
      },
      {
        type: "poboljsanje",
        text: "Proširena tražilica članova te Excel/CSV izvoz i uvoz kako bi obuhvatili sva nova polja."
      }
    ]
  },
  {
    version: "v15.11.2026",
    dateLabel: "15/11/2026",
    title: "Širi prikaz detalja (Sjednice, Adresar, Predavanja), stalni izbornik i administratorski alat za čišćenje datuma i uplata",
    badge: "Izdanje 15.11.2026",
    changes: [
      {
        type: "poboljsanje",
        text: "Potpuno preuređen i opširno proširen Korisnički priručnik (/manual): izrađen je cjeloviti edukacijski vodič kroz svih 17 poglavlja sustava s brzim uvodom za nove korisnike u 5 pravila, detaljnim koracima i natuknicama za svaki modul (prva prijava, prozor 'Što je novo', matična knjiga članova, značenje statusa/medalja/preminulih, pragovi članstva, pozivnice, opomene i rođendanske čestitke, čišćenje baze i 01/01/2007, sjednice, predavanja, knjižnica, projekti i rodoslovni upiti, arhiv, INBOX, donacije, izvješća, postavke i backup), sekcijom Često postavljanih pitanja (FAQ) te opcijama proširivanja/sažimanja poglavlja i ispisa priručnika."
      },
      {
        type: "novo",
        text: "Rođendanska e-mail čestitka članovima: dodana je opcija slanja prigodne rođendanske čestitke putem e-pošte (iz prozora 'Što je novo', popisa članova i kartona člana), uz obavezni pregled i uređivanje predloška prije odobrenja i slanja te trajno bilježenje datuma i vremena slanja u evidenciji člana i dnevniku aktivnosti."
      },
      {
        type: "poboljsanje",
        text: "Registar članova: uklonjene su donje informativne kartice ('Stopa rasta', 'Godišnja skupština' i 'Hitan zadatak') s dna popisa članova radi preglednijeg prikaza."
      },
      {
        type: "novo",
        text: "Pragovi članstva — novo pravilo za članove bez uplata: u Postavkama pod 'Pragovi članstva' dodana je opcija (checkbox) kojom se određuje da član bez ijedne upisane uplate članarine ne može biti aktivan član, neovisno o datumu upisa u društvo. Od ovog pravila izuzeti su samo počasni članovi i članovi oslobođeni plaćanja članarine."
      },
      {
        type: "novo",
        text: "Nadolazeći rođendani u prozoru 'Što je novo u društvu?': prilikom prijave u sustav sada se automatski prikazuje i popis članova kojima je rođendan u narednih 15 dana (s datumom i brojem preostalih dana)."
      },
      {
        type: "ispravak",
        text: "Prikaz počasnog člana, preminulih članova i aktivnih uloga u Registru članova: u stupcu 'Uloga' (i na mobilnim karticama) prikazuju se samo trenutno aktivne uloge uz kompaktne vizualne oznake — ikonu medalje za počasne članove (bez teksta radi preglednosti) i crni križ (✝) uz sivi transparentni overlay preko cijelog retka/kartice za preminule članove."
      },
      {
        type: "poboljsanje",
        text: "Širi prikaz detalja sjednica, adresara i predavanja: prilikom otvaranja pojedine stavke u modulima Sjednice i glasovanje, Adresar i Predavanja/druženja, detaljni prikaz sada zauzima punu radnu površinu od glavnog bočnog izbornika do desnog ruba ekrana (ispod gornje trake brze navigacije), čime su sadržaj i forme znatno pregledniji."
      },
      {
        type: "ispravak",
        text: "Stalna prisutnost izbornika na svim pregledima: glavni bočni izbornik i gornja brza navigacija sada ostaju stalno vidljivi i dostupni prilikom pregleda detalja sjednica, kontakata i predavanja, kao i na stranici profila pojedinog člana (/members/[id])."
      },
      {
        type: "novo",
        text: "Privremeni administratorski alat za čišćenje baze članova: u Registru članova dodan je alat dostupan isključivo administratoru za brzo masovno brisanje datuma upisa, masovno brisanje svih uplata, automatsku pretvorbu prepoznatljivih datuma u standardni ISO format, masovno popunjavanje nedostajućih datuma učlanjenja na 01/01/2007, brzi gumb za postavljanje 01/01/2007 kod svakog člana s očitanom greškom u datumu upisa, opciju za prolazak kroz sve uplate i datume upisa radi preračunavanja i ispravka statusa članova (Aktivan, Dug, Ispisan) u bazi te izravno (inline) uređivanje u tablici. Sustav automatski detektira i označava datume neispravnog ili nestandardnog formata uz poseban filter 'KRIVI DATUMI' te štiti aktivne članove od automatskog prijelaza u status 'Ispisan/a' dok su im datumi i uplate obrisani."
      }
    ]
  },
  {
    version: "v12.11.2026",
    dateLabel: "12/11/2026",
    title: "Razdvajanje server/client koda za Docker build, generator pojmova bez preklapanja i serijska priprema mailova",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "ispravak",
        text: "Razdvajanje klijentskih i poslužiteljskih modula (Next.js & Docker build): Uklonjena greška 'Can't resolve fs' i uvoz better-sqlite3 u Client Components. Katalog djelatnosti izdvojen je u klijentski siguran modul lib/mailcrawl/constants.ts, a svi moduli koji pristupaju SQLite bazi ili datotečnom sustavu (lib/db-path.ts, lib/mailcrawl/db.ts, lib/database.ts, lib/backup.ts, src/db/client.ts, src/services/scrapers/companyStorage.ts) zaštićeni su s 'server-only'. Dodatno je u next.config.mjs konfiguriran serverExternalPackages za better-sqlite3 i outputFileTracingExcludes čime je otklonjeno NFT upozorenje, a Next.js production build prolazi s 0 grešaka."
      },
      {
        type: "novo",
        text: "Generator pojmova za pretragu bez preklapanja (Donacije i kampanje): Implementiran pametni sustav za generiranje 5, 10 ili 15 novih pojmova i niša za pretragu hrvatskih gospodarskih subjekata i potencijalnih donatora. Sustav kombinira Gemini AI i bogati katalog hrvatskih tradicijskih obrta, baštinskih djelatnosti i gradova, uz trajnu evidenciju svih iskorištenih pojmova u bazi (search_query_history) koja jamči da se isti pojmovi i lokacije nikada ne pretražuju dvaput."
      },
      {
        type: "novo",
        text: "Serijska pretraga i automatska priprema mailova u 2 koraka: Korisnik može pregledati generirane pojmove, prilagoditi ih, ručno dodati ili ukloniti pojedine stavke, a zatim jednim klikom pokrenuti serijsku pretragu. Sustav sekvencijalno pretražuje registre i web, izvlači sve podatke (kontakt osoba, verificirani e-mail, djelatnost, adresa) te odmah izrađuje personalizirani nacrt e-maila sa statusom 'Spremno za slanje' (draft_ready), uključujući HUB-3A uplatnicu i velika početna slova zamjenica iz poštovanja (Vi, Vaš)."
      },
      {
        type: "ispravak",
        text: "Prikaz modula Projekti i istraživanja prema dodijeljenim ovlastima: ispravljen problem gdje se modul nije prikazivao osobama koje imaju dozvolu vidjeti samo pojedine dijelove modula (npr. samo Projekti, ili samo Upiti i istraživanja na jednoj od tri razine: Zaprimljeno, U radu ili Završeno). Uvedena je funkcija getUserAccessRights koja robusno parsira i spaja prava pristupa bez obzira na oblik pohrane (objekt, JSON niz ili fallback kolona), a bočna traka i vršna brza navigacija sada dinamički i točno prikazuju odgovarajući naziv i poveznicu ('PROJEKTI I ISTRAŽIVANJA', 'UPITI I ISTRAŽIVANJA' ili 'PROJEKTI')."
      },
      {
        type: "poboljsanje",
        text: "Stalna dostupnost brze navigacije zaglavlja u modulu Projekti i istraživanja: brza navigacija zaglavlja (DesktopHeaderNav) premještena je na sam vrh stranice iznad kartica, čime je trajno dostupna i vidljiva bez obzira na to nalazi li se korisnik na kartici projekata ili evidenciji upita i istraživanja."
      },
      {
        type: "ispravak",
        text: "Usklađivanje moderatorskih i članskih dozvola za projekte: osigurano da moderatori i članovi s dodijeljenim ovlastima mogu nesmetano pristupiti modulu i raditi u njemu bez lažnih odbijenica pristupa u ProtectedRoute komponenti."
      }
    ]
  },
  {
    version: "v11.11.2026",
    dateLabel: "11/11/2026",
    title: "Što je novo od zadnje prijave, Puna širina nadzorne ploče, Brza navigacija u zaglavlju i 3 razine ovlasti za Upite i istraživanja",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "poboljsanje",
        text: "Fiksni i stalni Header i Footer: vršno zaglavlje i cjelovito podnožje aplikacije sada su trajno fiksirani i stabilni na vrhu i dnu ekrana neovisno o skrolanju radne površine; središnji sadržaj stranice nesmetano se skrola između njih uz prilagođene donje razmake."
      },
      {
        type: "poboljsanje",
        text: "Istaknut naziv RODOSLOVAC iznad logotipa: u bočnoj traci naziv sustava smješten je iznad logotipa društva uz znatno uočljiviju jantarno-zlatnu temu visoke vidljivosti i elegantnu stilizaciju."
      },
      {
        type: "poboljsanje",
        text: "Uklonjen tekst 'HRD Rodoslovac' iz zaglavlja: uklonjen je suvišni tekst i separator iz vršnog zaglavlja Nadzorne ploče, čime je prostor u potpunosti oslobođen za brzu navigaciju, sažetak novosti i funkcije korisnika."
      },
      {
        type: "novo",
        text: "Pravila pristupa za Funkcije u društvu: po zadanom svi prijavljeni članovi mogu pregledavati funkcije i trenutnu postavu odbora, dok je uređivanje i dodjeljivanje funkcija rezervirano isključivo za administratore, moderatore ili članove kojima je eksplicitno uključena ovlast uređivanja funkcija."
      },
      {
        type: "poboljsanje",
        text: "Automatsko otvaranje Nadzorne ploče pri prijavi: korisnik se nakon uspješne prijave u sustav automatski odmah preusmjerava na Nadzornu ploču (/) kao polaznu točku rada."
      },
      {
        type: "poboljsanje",
        text: "Izmještanje odjave i korisničkog profila u zaglavlje aplikacije: u vršnom zaglavlju uklonjeno je suvišno globalno polje za pretraživanje, a na njegovo mjesto postavljen je jasan prikaz prijavljenog korisnika s ulogom i ikonom za brzu odjavu; istovremeno je gumb za odjavu uklonjen iz bočne trake."
      },
      {
        type: "poboljsanje",
        text: "Zajedničko podnožje aplikacije (Footer): korisnički priručnik, popis promjena (Changelog), staza pohrane baze podataka, oznaka verzije i autorska prava premješteni su na dno ekrana u cjeloviti footer čime je bočni izbornik oslobođen i sada prikazuje više izborničkih stavki bez zagušenja."
      },
      {
        type: "ispravak",
        text: "Ispravak filtriranja Upita i istraživanja za pojedinačne razine ovlasti: riješen problem gdje član s odobrenom samo jednom razinom pristupa (npr. samo U radu ili samo Zaprimljeno) nije vidio podatke; ploča se sada dinamički prilagođava odobrenoj razini, podržava sve statusne oznake i omogućuje trenutan pregled odgovarajućih istraživanja."
      },
      {
        type: "ispravak",
        text: "Ispravak redoslijeda direktive 'use client' za Turbopack i Docker build: premještena direktiva 'use client' na apsolutni početak datoteka (contacts-content, lectures-content, library-content, meetings-content, projects-content) prije import naredbi te optimizirano trasiranje datoteka u API ruti istraživanja, čime je uspješno uklonjeno 17 build grešaka i osiguran stabilan Next.js i Docker build."
      },
      {
        type: "ispravak",
        text: "Ispravak i precizno računanje sažetka „Što je novo u Društvu”: uvedena nova tablica praćenja prijava 'user_login_tracking' koja univerzalno i perzistentno bilježi prethodnu prijavu i potvrdu pregleda kako za administratora tako i za redovne članove. Prikazuju se isključivo promjene nastale od zadnje prijave: točan broj i pregled primljenih mailova, broj poslanih mailova, neodgovoreni i neriješeni e-mailovi i upiti koji čekaju obradu, te nove sjednice, predavanja, uplate i zabilješke, uz trenutno resetiranje novih stavki nakon klika na potvrdu."
      },
      {
        type: "poboljsanje",
        text: "Vraćena puna dostupna širina Nadzorne ploče: uklonjeno uže ograničenje širine (max-w-7xl) te je omogućen pregled i raspored elemenata preko cjelokupne raspoložive širine zaslona (w-full) za maksimalnu preglednost na svim monitorima."
      },
      {
        type: "novo",
        text: "Brza navigacija u zaglavlju po cijeloj širini za računala: u vršnom zaglavlju aplikacije (samo za prikaz na stolnim i prijenosnim računalima) dodane su ikone po uzoru na bočni izbornik s brzim prečacima, oznakom aktivnog modula i nazivima na lebdenje mišem, omogućujući trenutan skok između cjelina sustava."
      },
      {
        type: "novo",
        text: "Trostupanjski sustav ovlasti za Upite i istraživanja: uvedene tri neovisne razine pristupa – ZAPRIMLJENO (pogled, uređivanje), U RADU (pogled, uređivanje) i ZAVRŠENO (pogled, uređivanje). Prava se konfiguriraju po članu u Postavkama i detaljima člana, a sučelje automatski filtrira kartice, prilagođava stupce na ploči i zaključava uređivanje za faze u kojima korisnik ima samo pravo pregleda."
      },
      {
        type: "novo",
        text: "Automatski A4 PDF privitak uz e-mail obavijesti: prilikom slanja e-mail obavijesti iz bilo koje sjednice, sastanka ili predavanja, sustav automatski generira službeni A4 PDF dokument (zapisnik sjednice ili izvještaj predavanja sa svim podacima, dnevnim redom, evidencijama i točnim funkcijama članova) te ga prilaže kao privitak (PDF attachment) uz poslanu e-poštu; u dijalogu za slanje dodana je vizualna potvrda priloženog dokumenta i gumb za brzi pregled PDF-a prije samog slanja."
      },
      {
        type: "ispravak",
        text: "Prikaz stvarnih funkcija članova u PDF izvještajima i sučelju na datum događanja: ispravljen problem gdje je u tablicama prisutnih članova na sjednicama i predavanjima svima pisalo općenito „Član” umjesto njihove stvarne funkcije/dužnosti u Društvu (npr. Predsjednik izvršnog odbora, Tajnik, Zamjenik predsjednika Društva, Član Nadzornog odbora i dr.). Sustav sada precizno provjerava mandate članova na točan datum održavanja događanja i u PDF dokumentima (uključujući i evidenciju glasanja na sjednicama) te u sučelju prikazuje točne funkcije koje je član tada obnašao."
      },
      {
        type: "novo",
        text: "Izmjena naslova postojećih sjednica i predavanja: omogućeno brzo i izravno preimenovanje naslova sjednica i predavanja/druženja s popisa kartica (putem ikone olovčice i namjenskog dijaloga) te unutar samog zaglavlja pregleda detalja sjednice i predavanja uz trenutno spremanje u bazu podataka."
      },
      {
        type: "poboljsanje",
        text: "Verifikacija i obogaćenje cjelovitog sustava sigurnosnih kopija (Backup): potvrđeno da su sve novo dodane opcije (strukturirani Trezor računa 'vault', tekstualne bilješke 'vaultNotes', sve postavke 'settings', sjednice i predavanja s dnevnim redom i prisutnošću, ankete i Dnevnik aktivnosti) 100% uključeni u automatski i ručni Dropbox ZIP backup te u Dry-Run simulaciju povrata; JSON izvoz baze dodatno proširen evidencijama pošiljatelja (mail_senders), pročitanih mailova (mail_reads) te bazama donacija i scrapera."
      },
      {
        type: "novo",
        text: "Strukturirani Trezor vjerodajnica po platformama: uz slobodni tekstualni unos, dodan je cjeloviti sustav za unos i upravljanje korisničkim imenima i lozinkama po pojedinačnim servisima i platformama (npr. Gmail, PuTTY / SSH, CPanel, Hosting, Google Cloud, Dropbox, Carnet) s brzim predlošcima, generatorom jakih lozinki i kopiranjem jednim klikom."
      },
      {
        type: "novo",
        text: "Sigurnost i primopredaja dužnosti Trezora: ugrađen je gumb za trenutni ispis i izvoz cjelovitog Trezora za potrebe primopredaje ovlasti novom administratoru, maskiranje lozinki sa zvjezdicama i mogućnošću pojedinačnog ili grupnog otkrivanja."
      },
      {
        type: "novo",
        text: "Drag & Drop prijenos datoteka na Google Drive: omogućeno jednostavno povlačenje i ispuštanje datoteka izravno s računala na površinu preglednika ili izravno na određenu mapu (u tablici ili mreži) s animiranim vizualnim overlayem, prikazom ciljne mape i podrškom za prijenos više datoteka odjednom."
      },
      {
        type: "novo",
        text: "Prikaz napretka učitavanja (Upload Progress): dodana plutajuća statusna traka s brojačem i trakom napretka pri prijenosu više datoteka na Google Drive."
      },
      {
        type: "poboljsanje",
        text: "Reorganizacija stavki na Google Drive-u: omogućeno povlačenje postojećih datoteka unutar sučelja u druge mape (Drive item move) uz automatsko bilježenje u Dnevnik aktivnosti."
      },
      {
        type: "novo",
        text: "Službeni identitet aplikacije „Rodoslovac”: naziv sustava istaknut je u bočnoj navigaciji, mobilnom zaglavlju, nadzornoj ploči, uvodnom zaslonu (Boot Splash), prijavi i korisničkom priručniku bez narušavanja postojećeg dizajna i vizualnog identiteta HRD „Pavao Ritter Vitezović”."
      },
      {
        type: "novo",
        text: "A4 PDF gumb u istaknutoj boji na svim sjednicama i predavanjima: na svakoj kartici sjednice i predavanja/druženja te unutar dijaloga detalja dodan je crveni (rose) 'PDF' gumb za trenutno generiranje službenog izvještaja."
      },
      {
        type: "novo",
        text: "Potpuni A4 PDF izvještaj sjednice i predavanja s marginama za pregled i ispis: generira dokument sa svim raspoloživim podacima (osnovni podaci, voditelj/predavači, dnevni red, cjeloviti zapisnik/sažetak, tablica prisutnih članova s funkcijama, rezultati svih provedenih glasanja uz sjednicu, popis priloga, evidencija poslanih obavijesti i potpisni blok) uz ugrađeni preglednik za ispis i preuzimanje."
      }
    ]
  },
  {
    version: "v09.11.2026",
    dateLabel: "09/11/2026",
    title: "A4 Landscape PDF export izvješća s prikvačivanjem sjednici/predavanju, unificirani datumi (DD/MM/YYYY) i sažeti Dnevnik aktivnosti",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Službeni A4 Landscape PDF export izvješća s marginama: generiranje čistog vektorskog PDF dokumenta u vodoravnom A4 formatu (297×210 mm) s definiranima marginama, zaglavljem na svakoj stranici, tablicama koje se ne lome na prijelazu stranica i numeracijom stranica, uz prilagođeni '@page { size: A4 landscape; margin: 12mm 14mm; }' i za izravni ispis iz preglednika."
      },
      {
        type: "novo",
        text: "Prikvačivanje PDF izvješća sjednici ili predavanju: odmah nakon generiranja PDF-a (ili putem gumba 'Prikvači sjednici / predavanju') otvara se dijalog koji omogućuje odabir konkretne sjednice ili predavanja te automatsko pohranjivanje i povezivanje PDF dokumenta u odjeljak 'Prilozi'."
      },
      {
        type: "poboljsanje",
        text: "Unificirani prikaz i unos datuma u formatu DD/MM/YYYY (odnosno DD/MM/YYYY HH:mm za vremenske oznake) kroz sve module aplikacije: Nadzorna ploča, Članstvo i matična knjiga, Upiti i istraživanja, Projekti, Sjednice, Predavanja, E-pošta (Gmail), Donacije, Google Drive, Dnevnik aktivnosti, Izvješća i Excel/CSV izvozi."
      },
      {
        type: "poboljsanje",
        text: "Prilagođena polja za odabir datuma (DateFormattedInput i DateOrYearInput): sva polja za unos datuma vizualno prikazuju i prihvaćaju format DD/MM/YYYY uz ikonu kalendara za odabir datuma neovisno o postavkama jezika preglednika ili operacijskog sustava."
      },
      {
        type: "poboljsanje",
        text: "Generator periodičkih izvješća (/reports): unaprijed definirani raspon datuma (Od datuma – Do datuma) pri otvaranju modula automatski se postavlja na razdoblje od mjesec dana unatrag do dana izrade izvješća."
      },
      {
        type: "ispravak",
        text: "Ispravljena putanja baze u API ruti glasovanja anketa (/api/polls/my-votes) kako bi koristila centraliziranu putanju DatabaseService.getDatabasePath() umjesto lokalne fiksne putanje, čime je postignuta stopostotna dosljednost centralnog spremanja svih baza."
      },
      {
        type: "ispravak",
        text: "Trajno uklanjanje Administratora s popisa članova: sistemski račun Administratora potpuno je odvojen od tablice 'members' (lozinka i osobne bilješke vode se isključivo u sistemskim postavkama), postojeća administrativna stavka automatski se briše pri inicijalizaciji baze, a dodana je višeslojna zaštita u bazi, servisu i sučelju koja trajno sprječava upis ili prikaz Administratora među članovima Društva."
      },
      {
        type: "poboljsanje",
        text: "Redizajnirano poglavlje 'VIII. Dnevnik ključnih operacija i aktivnosti sustava (Sažetak)' u izvješćima: umjesto višestraničnog ispisa pojedinačnih zapisa, aktivnosti se automatski sumiraju kroz kartice po funkcionalnim područjima, tablicu aktivnosti po administratorima/korisnicima s brojem ponavljanja te zbirni pregled po vrstama operacija u sustavu."
      }
    ]
  },
  {
    version: "v08.11.2026",
    dateLabel: "08/11/2026",
    title: "Upravljanje istraživanjima u 3 faze, integracija 'U istraživanje' iz Gmail Inboxa i službeno slanje mailova s HUB-3A uplatnicom",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Gmail integracija 'U istraživanje': jednim klikom izravno iz pristigle poruke u Inboxu sustav automatski klasificira mail kao upit za rodoslovno istraživanje, preuzima ime i prezime, email pošiljatelja, datum zaprimanja, naslov, sadržaj te automatski preuzima i pohranjuje sve privitke iz poruke."
      },
      {
        type: "novo",
        text: "3-fazno upravljanje upitima i istraživanjima: statusi 'Zaprimljeno (Nedodijeljeno)', 'U radu' i 'Završeno' uz novi 3-stupačni vizualni pregled (Ploča po fazama) i mrežni pregled."
      },
      {
        type: "novo",
        text: "Službeno slanje maila istraživaču: slanje sa službene adrese Društva direktno dodijeljenom istraživaču (To) s pošiljateljem upita u CC-u i svim automatski priloženim privicima, uz vidljivi trag u INBOX-u."
      },
      {
        type: "novo",
        text: "Službeno slanje obavijesti tražitelju: slanje zahvale na upitu s obavijesti o trenutačnoj potkapacitiranosti i prosljeđivanju prvom slobodnom istraživaču."
      },
      {
        type: "novo",
        text: "Obavezni blok za podršku i donaciju Društvu s HUB-3A 2D barkodom: svaki mail poslan kroz modul istraživanja automatski sadrži poziv na učlanjenje, tablicu s podacima za uplatu te generirani 2D barkod."
      },
      {
        type: "novo",
        text: "Detaljna interna evidencija poslanih e-mailova (email_logs): unutar svakog istraživanja trajno se bilježi tko je poslao mail, datum i vrijeme, kome (To/CC) i pregled poslane poruke."
      },
      {
        type: "novo",
        text: "Opcija slanja TEST e-maila iz istraživanja: mogućnost probnog slanja maila na adresu administratora ili proizvoljno upisanu e-mail adresu (s oznakom [TEST], bez slanja podnositelju u CC i bez promjene statusa upita)."
      },
      {
        type: "poboljsanje",
        text: "Unificirani donacijski blok, 2D HUB-3A barkod i potpis između modula 'Donacije & kampanje' i 'Upiti i istraživanja': uklonjen OIB iz tablice podataka za uplatu, postavljen iznos '50,00 EUR (ili proizvoljni iznos prema Vašim mogućnostima)' u tekstu i u 2D barkodu (50 €), povećana visina 2D barkoda za 25% radi lakšeg skeniranja te izjednačen službeni potpis s logotipom Društva."
      },
      {
        type: "poboljsanje",
        text: "Povezanost poruka u Gmail Inboxu s istraživanjima: u popisu i detaljima mailova prikazuje se bedž istraživanja s ID-em i dodijeljenim istraživačem te mogućnošću trenutnog otvaranja."
      }
    ]
  },
  {
    version: "v05.11.2026",
    dateLabel: "05/11/2026",
    title: "Centralizacija baza podataka, Ručni upis donatora, Google pretraga tvrtki, Evidencija čitanja mailova i Potpuni priručnik",
    badge: "Prethodno izdanje",
    changes: [
      {
        type: "novo",
        text: "Centralna produkcijska lokacija svih baza podataka (/var/data/prv_data/db/) za sve module (app.db, mailcrawl.db, company_scraper.db) s automatskom migracijom."
      },
      {
        type: "novo",
        text: "Ručni upis donatora i direktnih donacija (izvan e-mail kampanja): evidencija uplata na žiro račun, u gotovini ili putem donacijskog ugovora, uz trenutno uključivanje u statistiku i izvješća."
      },
      {
        type: "novo",
        text: "Google Search Fallback za donacije: ako u poslovnim registrima nema rezultata za traženi pojam, sustav automatski pretražuje prvih 20 hrvatskih tvrtki na Googleu, posjećuje njihove web stranice i izvlači e-mail adrese."
      },
      {
        type: "novo",
        text: "Pamćenje pretraživanih pojmova (search_query_history): sustav pamti svaki pretraženi pojam i grad te upozorava korisnika kako se ne bi pretraživalo duplo."
      },
      {
        type: "novo",
        text: "Evidencija pročitanih mailova bez odgovora (mail_reads): ako je dolazni e-mail pročitan, a na njega nije odgovoreno niti je proslijeđen, sustav bilježi i prikazuje tko je pročitao mail uz napomenu '(bez odgovora)'."
      },
      {
        type: "novo",
        text: "Zasebna stranica Popis promjena (/changelog) i informativni linkovi u podnožju (footeru) navigacije."
      },
      {
        type: "novo",
        text: "Unaprijeđena karta predavanja i gostovanja (/lectures): dodano polje za odabir Grada/Mjesta (preko 150 hrvatskih gradova, općina i mjesta gostovanja), automatsko prepoznavanje padeža i dvorana te grupiranje događanja po gradu s prikazom broja održanih predavanja na markeru."
      },
      {
        type: "poboljsanje",
        text: "Novi format oznake verzije prema datumu zadnje promjene (v05.11.2026) s većim i čitljivijim prikazom koji klikom otvara Changelog."
      },
      {
        type: "poboljsanje",
        text: "Proširenje Backup Dry-run simulacije: automatska provjera svih 3 baza podataka, novih tablica (mail_senders, mail_reads, search_query_history) i integriteta podataka."
      },
      {
        type: "poboljsanje",
        text: "Korisnički priručnik premješten u footer i dorađen do posljednjeg detalja s uputama za apsolutno sve stavke i module aplikacije."
      }
    ]
  },
  {
    version: "v30.10.2026",
    dateLabel: "30/10/2026",
    title: "Generator periodičkih izvješća, Evidencija pošiljatelja e-mailova i Ime Administratora",
    badge: "Velika nadogradnja",
    changes: [
      {
        type: "novo",
        text: "Generator periodičkih izvješća (/reports): odabir datuma od-do, brzi prečaci, detaljan tekstualni zapisnik svih novih članova, uplata članarina, donacija, sjednica, predavanja te broja primljenih i poslanih e-mailova."
      },
      {
        type: "novo",
        text: "Ispis službenog PDF memoranduma s potpisima, izvoz u CSV/Excel te gumb za kopiranje cjelovitog tekstualnog izvješća u međuspremnik."
      },
      {
        type: "novo",
        text: "Interna evidencija pošiljatelja e-mailova (mail_senders): praćenje tko je poslao ili odgovorio na mail s obojenim bedževima prema ulozi, bez spremanja tijela mailova ili privitaka na lokalni disk."
      },
      {
        type: "novo",
        text: "Mogućnost upisa imena i prezimena Administratora u Postavkama (Sigurnost -> Informacije o profilu), obuhvaćeno sigurnosnom kopijom (backupom)."
      },
      {
        type: "poboljsanje",
        text: "Proširen sustav sigurnosnih kopija (Backup) kako bi uz app.db i mailcrawl.db uključivao i company_scraper.db s WAL checkpointom."
      },
      {
        type: "ispravak",
        text: "Riješen problem statičke evaluacije tijekom Docker produkcijskog builda (force-dynamic na API rutama)."
      }
    ]
  },
  {
    version: "v29.10.2026",
    dateLabel: "29/10/2026",
    title: "Unaprjeđenje Gmail modula, Inline uplatnice i Prošireni pregled za dužnike",
    badge: "E-mail & Financije",
    changes: [
      {
        type: "novo",
        text: "Ugradnja (embedding) slika uplatnice i 2D barkoda izravno u tijelo e-maila za dužnike članarine, uz zadržavanje slika i u privitku."
      },
      {
        type: "poboljsanje",
        text: "Dvostruko proširen popup prozor za pregled i slanje obavijesti dužnicima radi preglednijeg čitanja cijelog e-maila."
      },
      {
        type: "poboljsanje",
        text: "Uklonjen dio o prijavi u sustav iz e-mail obavijesti za dužnike članarine."
      },
      {
        type: "ispravak",
        text: "Potpuna RFC rekonstrukcija MIME multipart/related strukture za pravilan prikaz logotipa u potpisu i slika iz Gmail predložaka."
      }
    ]
  },
  {
    version: "v25.10.2026",
    dateLabel: "25/10/2026",
    title: "Katalog hrvatskih tvrtki (Croatia.biz), Kampanje za donacije i HUB-3A barkod",
    badge: "Donacije & AI",
    changes: [
      {
        type: "novo",
        text: "Integracija croatia.biz kataloga (343 hrvatska grada i mjesta) i sustav za automatsko obogaćivanje podataka o tvrtkama."
      },
      {
        type: "novo",
        text: "Google Gemini AI personalizacija donacijskih pisama s automatskim generiranjem službenog HUB-3A PDF417 2D barkoda za uplate."
      },
      {
        type: "novo",
        text: "Oznaka i reaktivacija neispravnih mail adresa u registru poslanih te prikaz statistike donacija na Nadzornoj ploči."
      },
      {
        type: "poboljsanje",
        text: "Zaštita od duplikata (trajni registar poslanih) i evidencija broja slanja po subjektu."
      }
    ]
  },
  {
    version: "v15.10.2026",
    dateLabel: "15/10/2026",
    title: "Temeljni sustav HRD-CMS: Članstvo, Sjednice, Knjižnica, Arhiv, Trezor i Dropbox Backup",
    badge: "Osnovni sustav",
    changes: [
      {
        type: "novo",
        text: "Matična knjiga članova, automatsko praćenje statusa članarina (AKTIVAN / DUG), iskaznice i povijest uplata."
      },
      {
        type: "novo",
        text: "Sjednice i elektroničko glasovanje (ankete, kvorum, dnevni red, zapisnici i PDF dokumentacija)."
      },
      {
        type: "novo",
        text: "Moduli: Knjižnica (knjige, časopisi, vanjske knjižnice), Predavanja i druženja, Projekti društva, Arhiv i rodoslovni upiti, Ljetopis društva."
      },
      {
        type: "novo",
        text: "Sigurnosni Trezor lozinki, automatski i ručni Backup na Dropbox te pristupačni prikaz (Zoom) za slabovidne osobe."
      }
    ]
  }
]
