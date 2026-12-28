# FinancialTrend

Watchlist di investimenti con **punteggio trasparente**: ogni titolo riceve un punteggio da 0 a 100 calcolato con criteri dichiarati e modificabili. La dashboard segue **62 strumenti** e mostra Top 10, sezione Esplora con ricerca e ordinamenti, indicatori, dettaglio del punteggio voce per voce con spiegazioni cliccabili, notizie recenti, scenari statistici a 3 e 6 mesi, confronto tra due strumenti, loghi, preferiti, filtro per i titoli indicativamente acquistabili su Revolut, tema chiaro/scuro e navigazione fissa tipo app.

> **Disclaimer** — FinancialTrend è uno strumento informativo e didattico. Il punteggio riassume criteri statistici dichiarati (vedi sotto) e **non è consulenza finanziaria né una raccomandazione di investimento**. Gli scenari futuri sono fasce statistiche basate su andamento e volatilità passati, **non previsioni**: il passato non garantisce il futuro. La decisione di investire, e il rischio, restano sempre tuoi.

## Cosa contiene

| File | A cosa serve |
| --- | --- |
| `watchlist.json` | 62 strumenti seguiti (Big Tech e software, semiconduttori, finanza/pagamenti, sanità, energia, consumi, industriali, ETF USA, ETF UCITS, internazionali) e pesi del punteggio. **È il file da modificare per personalizzare.** |
| `update_data.py` | Script Python (solo libreria standard) che scarica i dati, calcola indicatori e punteggio e aggiorna `data.json`, `history.json` e il database locale. |
| `index.html`, `style.css`, `app.js` | Dashboard statica, pronta per GitHub Pages. Grafici disegnati in canvas, nessuna libreria esterna. |
| `data.json` | Dati correnti letti dalla dashboard (generato dallo script). |
| `history.json` | Snapshot giornalieri append-only: data, ticker, prezzo, punteggio. |
| `.github/workflows/update.yml` | Aggiornamento automatico giornaliero con GitHub Actions. |
| `tests/` | Test offline per le funzioni di calcolo. |

Il database SQLite `financialtrend.db` (tabelle `snapshots` e `prices`) viene creato in locale dallo script ed è escluso da Git tramite `.gitignore`: su GitHub vanno codice e JSON, non il database.

## Come funziona il punteggio

Ogni voce vale 0–100 e il totale è la media pesata secondo questi pesi (modificabili in `watchlist.json`, chiave `pesi`):

| Voce | Peso | Cosa misura |
| --- | ---: | --- |
| Andamento | 25% | Rendimenti a 1, 3, 6 e 12 mesi (pesati 20/30/30/20) |
| Trend | 20% | Prezzo rispetto alle medie mobili a 50 e 200 giorni, incrocio tra le medie, RSI a 14 giorni (zona 45–65 premiata, estremi penalizzati) |
| Stabilità | 15% | Volatilità annualizzata: più è bassa, più il punteggio è alto |
| Rischio / drawdown | 10% | Massima caduta dell'ultimo anno e distanza dai massimi a 52 settimane |
| Volumi / liquidità | 10% | Controvalore medio giornaliero e volume recente rispetto alla media |
| Notizie / sentiment | 10% | Sentiment semplice (parole positive/negative) sui titoli del feed RSS Yahoo Finance |
| Diversificazione | 10% | Correlazione media con il resto della watchlist: più è bassa, più il punteggio è alto |

Le formule sono commentate in italiano dentro `update_data.py`, così puoi leggerle e cambiarle.

**Scenari statistici**: per ogni titolo la dashboard disegna una fascia pessimistico/base/ottimistico a 6 mesi (percentili 10/50/90 di un modello log-normale con drift e volatilità stimati sull'ultimo anno). Serve a visualizzare l'incertezza possibile, non a prevedere il prezzo.

## Personalizzare

- **Cambiare i titoli**: modifica la lista `titoli` in `watchlist.json`. Ogni voce ha `ticker`, `nome`, `categoria`, `simbolo_stooq` (es. `aapl.us`, `vwce.de`), `simbolo_yahoo` (es. `VWCE.DE`, `CSPX.L`, `MC.PA`), `dominio` (logo), `revolut` (true/false, disponibilità indicativa UE) e `valuta` (USD/EUR/GBP).
- **Cambiare i pesi**: modifica la sezione `pesi` in `watchlist.json`. Non devono per forza sommare a 100: lo script normalizza.
- Poi rilancia `python3 update_data.py` per rigenerare i dati.

## Interfaccia, filtro Revolut e accesso libero

- **Loghi**: caricati dalle favicon dei siti ufficiali delle aziende/emittenti (campo `dominio`); se un logo non carica, la dashboard mostra le iniziali del ticker.
- **Filtro Revolut**: il pulsante "Solo acquistabili su Revolut" mostra solo i titoli con `revolut: true` e un badge "Revolut". La disponibilità è **indicativa** per un utente UE: gli ETF USA (SPY, QQQ, DIA, IWM, VTI, GLD) di norma non sono disponibili ai clienti retail UE per le regole PRIIPs, mentre gli ETF UCITS (VWCE.DE, CSPX.L, EUNL.DE, SXR8.DE, XDWD.DE) sono inclusi come indicativamente acquistabili. Verifica sempre in app Revolut prima di qualsiasi operazione.
- **Top ed Esplora sono due modalità diverse**: **Top** è la vetrina/podio dei 10 punteggi più alti secondo i criteri, con card grandi, prime 3 posizioni evidenziate con medaglie e gradiente, punteggio grande, mini-grafico sparkline degli ultimi 60 giorni, metriche prezzo/oggi/12 mesi in colonne separate che non si sovrappongono su mobile, legenda pesi cliccabile e filtri essenziali. **Esplora** è il catalogo da spulciare: ricerca prominente, filtri e ordinamenti, sezioni Migliori/Peggiori/Più mossi oggi/Preferiti e righe compatte tipo tabella con logo piccolo, nome, prezzo, variazione e punteggio piccolo, pensate per scorrere molti strumenti velocemente.
- **Animazioni**: entrata a cascata delle card/righe, transizioni fluide tra viste, podio con gradiente e leggero shine, barre punteggio che si riempiono, punteggi con count-up, sparkline e grafici che si disegnano, indicatore attivo animato nella barra di navigazione, feedback al tocco. Le animazioni usano solo trasformazioni/opacità e rispettano `prefers-reduced-motion`, che le disattiva/riduce.
- **Bolle e rimbalzi**: sfondo decorativo con 12 bolle traslucide colorate e delicate (più tenui in tema scuro) che galleggiano lentamente e due luci soffuse che respirano, dietro ai contenuti e senza interferire con lettura o tocchi; rimbalzi delicati (bounce) su medaglie del podio, logo, card Top in entrata elastica, stella preferito al tocco, chip dei pesi, icona attiva della barra di navigazione e count-up del punteggio con leggero overshoot. Nelle **Impostazioni** l'interruttore "Animazioni e bolle" (predefinito: attive, salvato in `localStorage`) spegne tutto; con `prefers-reduced-motion` bolle e bounce sono disattivati automaticamente.
- **Stile mobile**: superfici quasi opache e testo principale sempre ad alto contrasto in tema chiaro e scuro (preferenze salvate validate, valori ignoti riportati ai predefiniti), categorie abbreviate nelle card, chip dei pesi a capo tutti visibili, metriche prezzo/oggi/12 mesi intere senza tagli, barra inferiore quasi completamente opaca con indicatore selezionato contenuto e icone allineate, nomi società per intero nelle card Top, luci di sfondo tenui dietro la testata, badge Revolut mai spezzato, avatar Account rotondo e scala tipografica contenuta anche con testo grande.
- **Stile**: interfaccia "liquid glass" (vetro liquido): superfici traslucide con blur sopra gradienti delicati, bordi luminosi e angoli molto arrotondati, con gerarchia chiara — prezzo, punteggio e variazioni in grande, note e dettagli tecnici piccoli e attenuati. Le percentuali sono verdi se positive, rosse se negative, neutre a zero.
- **Impostazioni**: tema chiaro/scuro, dimensione testo, colore accento, densità schede, filtro Revolut predefinito e interruttore animazioni/bolle, con anteprima immediata e pulsante di ripristino; salvati nel browser (`localStorage`).
- **Navigazione**: barra fissa in basso su mobile e sidebar verticale su desktop (sfondo solido, icone SVG uniformi, voci in colonna con etichette intere) con **Top** (vetrina/podio dei 10 punteggi più alti secondo i criteri), **Esplora** (catalogo compatto di tutto il database: ricerca prominente, filtri categoria/Revolut, ordinamenti per punteggio/variazione/rendimento 12 mesi/prezzo/nome, sezioni rapide Migliori/Peggiori/Più mossi oggi/Preferiti), **Impostazioni** e **Account** (informazioni sul progetto, strumenti seguiti, preferiti, data aggiornamento, fonti). Toccando uno strumento si apre il dettaglio con grafico storico e fascia scenari.
- **Spiegazioni dei pesi**: in Top ogni peso (Andamento 25%, Trend 20%, Stabilità 15%, Rischio 10%, Volumi 10%, Notizie 10%, Diversificazione 10%) è cliccabile e apre una pagina che spiega cosa misura, come viene calcolata, perché conta, limiti ed esempio numerico.
- **Preferiti**: stella su ogni riga e nel dettaglio, salvati in `localStorage`, con filtro dedicato in Esplora.
- **Confronto tra due strumenti**: in Esplora tocca il pulsante ⇄ su due strumenti e poi "Apri confronto" (oppure usa "Confronta" dal dettaglio di uno strumento e scegli il secondo in Esplora). La vista Confronto mostra grafico storico normalizzato a 100 con due colori e legenda, tabella affiancata con prezzo, variazione oggi, rendimenti 1/3/6/12 mesi, punteggio e sottopunteggi, volatilità, drawdown, RSI e scenari a 3/6 mesi, con percentuali verdi/rosse e loghi. Dalla stessa vista puoi cambiare i due strumenti con i menu a tendina o scambiarli; non serve una quinta voce nella barra di navigazione.
- **Accesso libero**: la dashboard si apre direttamente, senza credenziali. I vecchi link alla vecchia pagina di accesso reindirizzano subito alla homepage.

## Avvio in locale

Serve solo Python 3.10+ (nessuna libreria da installare):

```bash
python3 update_data.py          # scarica i dati e genera data.json
python3 -m http.server 8000     # serve la dashboard in locale
# apri http://localhost:8000
```

Test delle funzioni di calcolo (offline, dati sintetici):

```bash
python3 -m unittest discover -s tests -v
```

## Aggiornamento automatico su GitHub

Il workflow `.github/workflows/update.yml` gira **ogni giorno feriale alle 06:30 UTC** (e a mano dalla scheda *Actions*): esegue `update_data.py` e committa `data.json` e `history.json` se sono cambiati. Con GitHub Pages attivo sul branch `main`, la dashboard si aggiorna da sola a ogni commit.

## Fonti dati e limiti

- **Prezzi**: prima Stooq (CSV giornaliero), con ripiego automatico su Yahoo Finance se Stooq non risponde o presenta una verifica anti-bot. La fonte usata per ogni titolo è indicata in dashboard e in `data.json`; gli errori per singolo titolo sono registrati nel campo `errori` senza bloccare gli altri.
- **Notizie**: feed RSS Yahoo Finance per ticker; i loghi arrivano dalle favicon dei siti ufficiali (servizio favicon di Google). il sentiment è un conteggio grezzo di parole positive/negative nei titoli, utile come segnale debole, non come analisi vera.
- I prezzi sono nella valuta di quotazione indicata in `watchlist.json` (dollari per i titoli USA/ADR, euro per ETF UCITS su Xetra e LVMH, dollari per CSPX.L) e possono essere rettificati per dividendi/split a seconda della fonte. Con 62 strumenti il download avviene in parallelo (8 alla volta) e i feed notizie hanno timeout brevi: se un feed non risponde, il sentiment resta neutro e la nota è registrata nei dati.
- Indicatori e punteggio guardano solo al passato dei prezzi e alle notizie recenti: non considerano fondamentali aziendali, valutazioni, tasse, costi o la tua situazione personale.
- I dati gratuiti possono avere ritardi, buchi o errori: verifica sempre i numeri importanti sulla fonte originale prima di qualsiasi decisione.
