# Full Body — Gym Tracker PWA (v4)

## Čo sa zmenilo vo verzii v4
1. **Apple-inspired svetlý dizajn (1 cvik = 1 obrazovka):**
   - Čisté off-white pozadie, biele karty s jemnými linkami, petrolejový akcent (`#0B6E75`), veľký nadpis `Full Body A/B/C`, kruhový indikátor priebehu a horizontálne pilulky cvikov.
   - Zbaliteľný 1-riadkový panel nastavení stroja (`Sedadlo: 4 · Doraz: 2 ›`), ktorý šetrí miesto na mobile.
   - Dvojriadková spodná lišta: `‹ Späť` | `Zapísať do Sheets` (počas pauzy zobrazí živý odpočet!) | `Ďalej ›` a pod ňou rýchle nástroje **`Audio`**, **`AOD`**, **`Settings`**.
2. **Priamy zápis do Google Sheets (`Upsert` v `Code.gs`):**
   - Appka štartuje na **dnešnom dátume** a slobodne si vyberieš **Full Body A, B alebo C** bez ohľadu na deň v týždni.
   - Ak pre daný dátum + typ už blok existuje, `Code.gs` ho **aktualizuje**.
   - Ak neexistuje (napr. v pondelok ideš Full Body B), `Code.gs` automaticky **skopíruje posledný blok typu B** pod koniec hárku `Tréningový Log` (zachová farby aj vzorce!), prepíše deň v týždni v nadpise, zapíše dátum do stĺpca `B` a doplní série `S1–S4`.
3. **Okamžitá aktualizácia PWA (`sw.js` v4):**
   - Pre `index.html` používa stratégiu *network-first*, takže budúce zmeny na GitHub Pages sa načítajú hneď pri prvom obnovení.
4. **Logika ostala nezmenená:**
   - Rovnaký `STORAGE_KEY` (`gym_v9_pwa_state_v1`), takže uložené nastavenia strojov, `/exec` URL, token, PR história, hlasitosť a AOD režim ostanú zachované.

## Nasadenie
1. **Google Sheets (Apps Script):** Otvor `Treningovy_Tracker_FullBody-v9` → **Rozšírenia → Apps Script**, nahraď obsah `Code.gs` novým súborom z tohto ZIP-u, ulož (`Ctrl+S`), a klikni **Nasadiť → Spravovať nasadenia → Upraviť → Verzia: Nová verzia → Nasadiť** (URL `/exec` zostane rovnaká!).
2. **GitHub Pages (`MDsupper/gym-tracker-v9-pwa`):** Nahraj do koreňa repozitára týchto 6 súborov (prepíš staršie): `index.html`, `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`.
