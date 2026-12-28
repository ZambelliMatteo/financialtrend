# FinancialTrend

Watchlist di investimenti con **punteggio trasparente**: ogni titolo riceve un punteggio da 0 a 100 calcolato con criteri dichiarati e modificabili. La dashboard mostra classifica, indicatori, dettaglio del punteggio voce per voce, notizie recenti e scenari statistici a 3 e 6 mesi, in uno stile neo-futurista tipo app finanziaria premium.

> **Disclaimer** — FinancialTrend è uno strumento informativo e didattico. Il punteggio riassume criteri statistici dichiarati (vedi sotto) e **non è consulenza finanziaria né una raccomandazione di investimento**. Gli scenari futuri sono fasce statistiche basate su andamento e volatilità passati, **non previsioni**: il passato non garantisce il futuro. La decisione di investire, e il rischio, restano sempre tuoi.

## Cosa contiene

| File | A cosa serve |
| --- | --- |
| `watchlist.json` | Titoli seguiti (categorie: Big Tech, ETF ampi, difensivi/dividendi, internazionali) e pesi del punteggio. **È il file da modificare per personalizzare.** |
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

- **Cambiare i titoli**: modifica la lista `titoli` in `watchlist.json`. Ogni voce ha `ticker` (simbolo Yahoo Finance), `nome`, `categoria` e `simbolo_stooq` (formato Stooq, es. `aapl.us`).
- **Cambiare i pesi**: modifica la sezione `pesi` in `watchlist.json`. Non devono per forza sommare a 100: lo script normalizza.
- Poi rilancia `python3 update_data.py` per rigenerare i dati.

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
- **Notizie**: feed RSS Yahoo Finance per ticker; il sentiment è un conteggio grezzo di parole positive/negative nei titoli, utile come segnale debole, non come analisi vera.
- I prezzi sono in dollari (titoli quotati USA, inclusi gli internazionali tramite ADR) e possono essere rettificati per dividendi/split a seconda della fonte.
- Indicatori e punteggio guardano solo al passato dei prezzi e alle notizie recenti: non considerano fondamentali aziendali, valutazioni, tasse, costi o la tua situazione personale.
- I dati gratuiti possono avere ritardi, buchi o errori: verifica sempre i numeri importanti sulla fonte originale prima di qualsiasi decisione.
