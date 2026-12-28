#!/usr/bin/env python3
"""
FinancialTrend — aggiornamento dati della watchlist.

Scarica lo storico prezzi (prima prova Stooq, ripiego Yahoo Finance),
calcola indicatori e un punteggio trasparente 0-100 con pesi dichiarati
in watchlist.json, stima scenari statistici futuri e salva:
  - data.json            (letto dalla dashboard)
  - history.json         (snapshot giornalieri, append-only)
  - financialtrend.db    (SQLite locale, escluso da Git)

IMPORTANTE: il punteggio è uno strumento informativo basato su criteri
dichiarati e modificabili. Non è consulenza finanziaria e non è una
raccomandazione di investimento: la decisione resta sempre dell'utente.

Solo libreria standard Python: nessuna dipendenza da installare.
"""

import csv
import io
import json
import math
import os
import re
import sqlite3
import statistics
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
WATCHLIST_PATH = os.path.join(BASE_DIR, "watchlist.json")
DATA_PATH = os.path.join(BASE_DIR, "data.json")
HISTORY_PATH = os.path.join(BASE_DIR, "history.json")
DB_PATH = os.path.join(BASE_DIR, "financialtrend.db")

USER_AGENT = "Mozilla/5.0 (compatible; FinancialTrend/1.0; +https://github.com)"
TIMEOUT = 15
TIMEOUT_NOTIZIE = 8

# Pesi di default (sovrascrivibili in watchlist.json, chiave "pesi").
PESI_DEFAULT = {
    "andamento": 25,        # rendimenti 1/3/6/12 mesi
    "trend": 20,            # prezzo vs medie mobili 50/200, RSI
    "stabilita": 15,        # volatilità annualizzata
    "rischio": 10,          # max drawdown 1 anno, distanza dai massimi
    "volumi": 10,           # liquidità e volume recente
    "notizie": 10,          # sentiment semplice dai titoli RSS
    "diversificazione": 10, # correlazione media con il resto della lista
}

DISCLAIMER = (
    "Strumento informativo: il punteggio riassume criteri dichiarati e "
    "modificabili (vedi pesi) e non è consulenza finanziaria né una "
    "raccomandazione di investimento. Gli scenari futuri sono fasce "
    "statistiche basate sul passato, non previsioni. La decisione di "
    "investire resta sempre tua."
)


# ---------------------------------------------------------------------------
# Funzioni matematiche di base (testate in tests/test_update_data.py)
# ---------------------------------------------------------------------------

def clamp(valore, minimo=0.0, massimo=100.0):
    """Limita un valore nell'intervallo [minimo, massimo]."""
    return max(minimo, min(massimo, valore))


def scala_lineare(x, x_min, x_max, y_min=0.0, y_max=100.0):
    """Mappa x da [x_min, x_max] a [y_min, y_max] in modo lineare, con clamp.

    Funziona anche con x_min > x_max (scala invertita: x più alto, y più basso).
    """
    if x_max == x_min:
        return (y_min + y_max) / 2.0
    frazione = (x - x_min) / (x_max - x_min)
    return clamp(y_min + frazione * (y_max - y_min), min(y_min, y_max), max(y_min, y_max))


def media_mobile(valori, periodo):
    """Media semplice degli ultimi `periodo` valori (None se non bastano)."""
    if len(valori) < periodo or periodo <= 0:
        return None
    return sum(valori[-periodo:]) / periodo


def rendimento_pct(valori, giorni):
    """Rendimento percentuale rispetto a `giorni` sedute fa (None se mancano)."""
    if len(valori) <= giorni or valori[-1 - giorni] == 0:
        return None
    return (valori[-1] / valori[-1 - giorni] - 1.0) * 100.0


def rendimenti_log_giornalieri(valori):
    """Rendimenti logaritmici giornalieri da una serie di prezzi."""
    out = []
    for prima, dopo in zip(valori, valori[1:]):
        if prima > 0 and dopo > 0:
            out.append(math.log(dopo / prima))
    return out


def volatilita_annualizzata_pct(valori, giorni=252):
    """Volatilità annualizzata (%) dai rendimenti log giornalieri recenti."""
    rend = rendimenti_log_giornalieri(valori[-(giorni + 1):])
    if len(rend) < 20:
        return None
    return statistics.pstdev(rend) * math.sqrt(252) * 100.0


def rsi(valori, periodo=14):
    """RSI classico di Wilder (None se i dati non bastano)."""
    if len(valori) <= periodo:
        return None
    guadagni, perdite = [], []
    for prima, dopo in zip(valori, valori[1:]):
        diff = dopo - prima
        guadagni.append(max(diff, 0.0))
        perdite.append(max(-diff, 0.0))
    media_guadagni = sum(guadagni[:periodo]) / periodo
    media_perdite = sum(perdite[:periodo]) / periodo
    for i in range(periodo, len(guadagni)):
        media_guadagni = (media_guadagni * (periodo - 1) + guadagni[i]) / periodo
        media_perdite = (media_perdite * (periodo - 1) + perdite[i]) / periodo
    if media_perdite == 0:
        return 100.0
    rs = media_guadagni / media_perdite
    return 100.0 - 100.0 / (1.0 + rs)


def max_drawdown_pct(valori):
    """Massima caduta percentuale dal picco precedente (valore <= 0)."""
    picco = None
    peggiore = 0.0
    for v in valori:
        if picco is None or v > picco:
            picco = v
        if picco:
            peggiore = min(peggiore, (v / picco - 1.0) * 100.0)
    return peggiore


def correlazione(serie_a, serie_b):
    """Correlazione di Pearson tra due serie di rendimenti (allineate in coda)."""
    n = min(len(serie_a), len(serie_b))
    if n < 20:
        return None
    a, b = serie_a[-n:], serie_b[-n:]
    ma, mb = statistics.fmean(a), statistics.fmean(b)
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    den = math.sqrt(sum((x - ma) ** 2 for x in a) * sum((y - mb) ** 2 for y in b))
    if den == 0:
        return None
    return num / den


# ---------------------------------------------------------------------------
# Sottopunteggi 0-100 (formule trasparenti, una per voce dei pesi)
# ---------------------------------------------------------------------------

def punteggio_andamento(rendimenti):
    """Rendimenti 1/3/6/12 mesi pesati (20/30/30/20), mappati da -30%..+30%."""
    pesi = {"1m": 0.20, "3m": 0.30, "6m": 0.30, "12m": 0.20}
    disponibili = [(rendimenti[k], p) for k, p in pesi.items() if rendimenti.get(k) is not None]
    if not disponibili:
        return 50.0
    composto = sum(r * p for r, p in disponibili) / sum(p for _, p in disponibili)
    return scala_lineare(composto, -30.0, 30.0)


def punteggio_trend(prezzo, sma50, sma200, rsi_valore):
    """Prezzo vs medie mobili + RSI in zona 'sana' (45-65 premia, estremi penalizzano)."""
    componenti = []
    if sma50:
        componenti.append(scala_lineare((prezzo / sma50 - 1) * 100, -10.0, 10.0))
    if sma200:
        componenti.append(scala_lineare((prezzo / sma200 - 1) * 100, -20.0, 20.0))
    if sma50 and sma200:
        componenti.append(scala_lineare((sma50 / sma200 - 1) * 100, -10.0, 10.0))
    if rsi_valore is not None:
        if 45 <= rsi_valore <= 65:
            componenti.append(85.0)
        elif rsi_valore > 65:
            componenti.append(scala_lineare(rsi_valore, 65.0, 90.0, 85.0, 25.0))
        else:
            componenti.append(scala_lineare(rsi_valore, 15.0, 45.0, 20.0, 85.0))
    if not componenti:
        return 50.0
    return sum(componenti) / len(componenti)


def punteggio_stabilita(volatilita_pct):
    """Volatilità bassa = punteggio alto (10% -> ~92, 60% -> ~8)."""
    if volatilita_pct is None:
        return 50.0
    return scala_lineare(volatilita_pct, 8.0, 65.0, 95.0, 5.0)


def punteggio_rischio(drawdown_pct, distanza_massimi_pct):
    """Drawdown contenuto e prezzo non troppo lontano dai massimi premiano."""
    parti = [scala_lineare(drawdown_pct, -45.0, 0.0, 5.0, 100.0)]
    if distanza_massimi_pct is not None:
        parti.append(scala_lineare(distanza_massimi_pct, -50.0, 0.0, 15.0, 90.0))
    return sum(parti) / len(parti)


def punteggio_volumi(volume_medio, prezzo, rapporto_volume):
    """Liquidità (controvalore medio giornaliero, scala log) + volume recente sano."""
    if not volume_medio or not prezzo:
        return 50.0
    controvalore = volume_medio * prezzo
    liquidita = scala_lineare(math.log10(max(controvalore, 1.0)), 6.0, 9.5, 25.0, 98.0)
    if rapporto_volume is None:
        return liquidita
    # Rapporto ideale 0,8-1,5; troppo basso o esplosivo penalizza un po'.
    if 0.8 <= rapporto_volume <= 1.5:
        recente = 85.0
    elif rapporto_volume < 0.8:
        recente = scala_lineare(rapporto_volume, 0.2, 0.8, 35.0, 85.0)
    else:
        recente = scala_lineare(rapporto_volume, 1.5, 4.0, 85.0, 45.0)
    return 0.7 * liquidita + 0.3 * recente


def punteggio_notizie(sentiment):
    """Sentiment -1..+1 -> 10..90; neutro (0) -> 50."""
    if sentiment is None:
        return 50.0
    return clamp(50.0 + 40.0 * sentiment, 10.0, 90.0)


def punteggio_diversificazione(correlazione_media):
    """Correlazione media bassa con il resto della lista = punteggio alto."""
    if correlazione_media is None:
        return 50.0
    return scala_lineare(correlazione_media, -0.2, 0.95, 100.0, 15.0)


def punteggio_totale(sottopunteggi, pesi):
    """Media pesata dei sottopunteggi secondo i pesi dichiarati."""
    totale_pesi = sum(pesi[k] for k in sottopunteggi if k in pesi)
    if totale_pesi == 0:
        return 50.0
    return sum(sottopunteggi[k] * pesi[k] for k in sottopunteggi if k in pesi) / totale_pesi


# ---------------------------------------------------------------------------
# Scenari statistici futuri (fascia, non previsione)
# ---------------------------------------------------------------------------

def scenari_futuri(prezzi, mesi=6):
    """Fascia pessimistico/base/ottimistico da modello log-normale.

    Drift e volatilità sono stimati dai rendimenti log giornalieri dell'ultimo
    anno. I percentili 10/50/90 sono calcolati in forma chiusa (deterministici,
    nessun campionamento casuale). È una descrizione dell'incertezza storica,
    NON una previsione del prezzo futuro.
    """
    if len(prezzi) < 60:
        return None
    rend = rendimenti_log_giornalieri(prezzi[-253:])
    if len(rend) < 40:
        return None
    mu = statistics.fmean(rend)          # drift giornaliero medio
    sigma = statistics.pstdev(rend)      # volatilità giornaliera
    prezzo0 = prezzi[-1]
    z = {"pessimistico": -1.2816, "base": 0.0, "ottimistico": 1.2816}  # p10/p50/p90
    serie = {"mesi": [], "pessimistico": [], "base": [], "ottimistico": []}
    for mese in range(0, mesi + 1):
        giorni = mese * 21  # ~21 sedute al mese
        serie["mesi"].append(mese)
        for nome, zz in z.items():
            valore = prezzo0 * math.exp((mu - sigma ** 2 / 2) * giorni + zz * sigma * math.sqrt(giorni))
            serie[nome].append(round(valore, 2))
    return serie


# ---------------------------------------------------------------------------
# Download dati: Stooq (primario) con ripiego Yahoo Finance
# ---------------------------------------------------------------------------

def _scarica(url, timeout=TIMEOUT):
    richiesta = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(richiesta, timeout=timeout) as risposta:
        return risposta.read().decode("utf-8", "replace")


def scarica_stooq(simbolo):
    """Storico giornaliero da Stooq in CSV: lista di (data, chiusura, volume)."""
    testo = _scarica(f"https://stooq.com/q/d/l/?s={simbolo}&i=d")
    if not testo.startswith("Date,"):
        # Stooq a volte risponde con una pagina di verifica anti-bot.
        raise ValueError("Stooq non ha restituito CSV (possibile verifica anti-bot)")
    righe = []
    for riga in csv.DictReader(io.StringIO(testo)):
        try:
            righe.append((riga["Date"], float(riga["Close"]), float(riga.get("Volume") or 0)))
        except (KeyError, TypeError, ValueError):
            continue
    if len(righe) < 60:
        raise ValueError(f"Stooq: solo {len(righe)} righe utili")
    return righe


def scarica_yahoo(ticker):
    """Ripiego: storico da Yahoo Finance (API chart), prezzi rettificati se presenti."""
    url = (f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(ticker, safe='')}"
           f"?range=5y&interval=1d")
    dati = json.loads(_scarica(url))
    risultato = dati["chart"]["result"][0]
    timestamp = risultato["timestamp"]
    indicatori = risultato["indicators"]
    chiusure = indicatori["quote"][0]["close"]
    volumi = indicatori["quote"][0].get("volume") or [0] * len(timestamp)
    rettificate = None
    if indicatori.get("adjclose"):
        rettificate = indicatori["adjclose"][0].get("adjclose")
    righe = []
    for i, ts in enumerate(timestamp):
        prezzo = None
        if rettificate and rettificate[i] is not None:
            prezzo = rettificate[i]
        elif chiusure[i] is not None:
            prezzo = chiusure[i]
        if prezzo is None:
            continue
        giorno = datetime.fromtimestamp(ts, tz=timezone.utc).date().isoformat()
        righe.append((giorno, float(prezzo), float(volumi[i] or 0)))
    if len(righe) < 60:
        raise ValueError(f"Yahoo: solo {len(righe)} righe utili")
    return righe


def scarica_storico(voce):
    """Prova Stooq, poi Yahoo. Restituisce (righe, fonte, note)."""
    note = []
    try:
        return scarica_stooq(voce["simbolo_stooq"]), "Stooq", note
    except Exception as exc:  # noqa: BLE001 - vogliamo continuare con il ripiego
        note.append(f"Stooq non disponibile ({exc}); usato ripiego Yahoo Finance")
    return scarica_yahoo(voce.get("simbolo_yahoo") or voce["ticker"]), "Yahoo Finance", note


# ---------------------------------------------------------------------------
# Notizie e sentiment semplice da RSS Yahoo Finance
# ---------------------------------------------------------------------------

PAROLE_POSITIVE = {
    "beat", "beats", "growth", "record", "surge", "surges", "jump", "jumps",
    "rally", "upgrade", "upgraded", "strong", "profit", "profits", "gain",
    "gains", "win", "wins", "approval", "approved", "breakthrough", "boost",
    "raises", "raised", "outperform", "bullish", "soar", "soars", "expand",
}
PAROLE_NEGATIVE = {
    "miss", "misses", "drop", "drops", "fall", "falls", "plunge", "downgrade",
    "downgraded", "weak", "loss", "losses", "lawsuit", "probe", "warning",
    "warns", "cut", "cuts", "decline", "declines", "bearish", "risk", "risks",
    "recall", "fraud", "bankruptcy", "slump", "tumble", "crash",
}


def sentiment_testo(testo):
    """Sentiment grezzo -1..+1 contando parole positive/negative note."""
    parole = re.findall(r"[a-z']+", testo.lower())
    pos = sum(1 for p in parole if p in PAROLE_POSITIVE)
    neg = sum(1 for p in parole if p in PAROLE_NEGATIVE)
    if pos + neg == 0:
        return 0.0
    return (pos - neg) / (pos + neg)


def scarica_notizie(ticker, massimo=3):
    """Ultime notizie dal feed RSS Yahoo Finance. Restituisce (notizie, sentiment, nota)."""
    url = (f"https://feeds.finance.yahoo.com/rss/2.0/headline"
           f"?s={urllib.parse.quote(ticker, safe='')}&region=US&lang=en-US")
    try:
        radice = ET.fromstring(_scarica(url, timeout=TIMEOUT_NOTIZIE))
    except Exception as exc:  # noqa: BLE001
        return [], None, f"Notizie non disponibili ({exc}); sentiment neutro"
    notizie, sentimenti = [], []
    for item in radice.iter("item"):
        titolo = (item.findtext("title") or "").strip()
        if not titolo:
            continue
        sentimenti.append(sentiment_testo(titolo))
        if len(notizie) < massimo:
            notizie.append({
                "titolo": titolo,
                "link": (item.findtext("link") or "").strip(),
                "data": (item.findtext("pubDate") or "").strip(),
            })
    sentiment = statistics.fmean(sentimenti) if sentimenti else None
    nota = None if sentimenti else "Nessuna notizia nel feed; sentiment neutro"
    return notizie, sentiment, nota


# ---------------------------------------------------------------------------
# Calcolo completo per un titolo
# ---------------------------------------------------------------------------

def analizza_titolo(voce, pesi):
    """Scarica e analizza un titolo. Solleva eccezione se i prezzi mancano."""
    righe, fonte, note = scarica_storico(voce)
    date_serie = [r[0] for r in righe]
    prezzi = [r[1] for r in righe]
    volumi = [r[2] for r in righe]

    prezzo = prezzi[-1]
    variazione_giorno = rendimento_pct(prezzi, 1)
    rendimenti = {
        "1m": rendimento_pct(prezzi, 21),
        "3m": rendimento_pct(prezzi, 63),
        "6m": rendimento_pct(prezzi, 126),
        "12m": rendimento_pct(prezzi, 252),
    }
    sma50 = media_mobile(prezzi, 50)
    sma200 = media_mobile(prezzi, 200)
    rsi_valore = rsi(prezzi, 14)
    volatilita = volatilita_annualizzata_pct(prezzi)
    drawdown = max_drawdown_pct(prezzi[-252:])
    massimo_52 = max(prezzi[-252:])
    distanza_massimi = (prezzo / massimo_52 - 1) * 100 if massimo_52 else None
    volume_medio = statistics.fmean(volumi[-63:]) if volumi else None
    volume_recente = statistics.fmean(volumi[-5:]) if volumi else None
    rapporto_volume = (volume_recente / volume_medio) if volume_medio else None

    notizie, sentiment, nota_notizie = scarica_notizie(voce.get("simbolo_yahoo") or voce["ticker"])
    if nota_notizie:
        note.append(nota_notizie)

    sottopunteggi = {
        "andamento": punteggio_andamento(rendimenti),
        "trend": punteggio_trend(prezzo, sma50, sma200, rsi_valore),
        "stabilita": punteggio_stabilita(volatilita),
        "rischio": punteggio_rischio(drawdown, distanza_massimi),
        "volumi": punteggio_volumi(volume_medio, prezzo, rapporto_volume),
        "notizie": punteggio_notizie(sentiment),
        # "diversificazione" viene aggiunta dopo, serve tutta la watchlist.
    }

    def arrotonda(v, cifre=2):
        return round(v, cifre) if isinstance(v, (int, float)) else None

    return {
        "ticker": voce["ticker"],
        "nome": voce["nome"],
        "categoria": voce["categoria"],
        "dominio": voce.get("dominio", ""),
        "revolut": bool(voce.get("revolut", False)),
        "nota_revolut": voce.get("nota_revolut", ""),
        "valuta": voce.get("valuta", "USD"),
        "fonte_prezzi": fonte,
        "data_ultimo_prezzo": date_serie[-1],
        "prezzo": arrotonda(prezzo),
        "variazione_giorno_pct": arrotonda(variazione_giorno),
        "rendimenti_pct": {k: arrotonda(v) for k, v in rendimenti.items()},
        "sma50": arrotonda(sma50),
        "sma200": arrotonda(sma200),
        "rsi14": arrotonda(rsi_valore, 1),
        "volatilita_annualizzata_pct": arrotonda(volatilita, 1),
        "max_drawdown_1a_pct": arrotonda(drawdown, 1),
        "distanza_massimi_52s_pct": arrotonda(distanza_massimi, 1),
        "volume_medio": int(volume_medio) if volume_medio else None,
        "rapporto_volume_recente": arrotonda(rapporto_volume),
        "sentiment_notizie": arrotonda(sentiment, 3),
        "notizie": notizie,
        "sottopunteggi": {k: round(v, 1) for k, v in sottopunteggi.items()},
        "scenari": scenari_futuri(prezzi, mesi=6),
        "serie": [{"data": d, "chiusura": round(p, 2)}
                  for d, p in zip(date_serie[-250:], prezzi[-250:])],
        "note": note,
        "_rendimenti_log": rendimenti_log_giornalieri(prezzi[-121:]),
        "_righe": righe,
    }


def aggiungi_diversificazione(titoli):
    """Correlazione media di ogni titolo con gli altri -> sottopunteggio."""
    for titolo in titoli:
        correlazioni = []
        for altro in titoli:
            if altro is titolo:
                continue
            c = correlazione(titolo["_rendimenti_log"], altro["_rendimenti_log"])
            if c is not None:
                correlazioni.append(c)
        media = statistics.fmean(correlazioni) if correlazioni else None
        titolo["correlazione_media"] = round(media, 3) if media is not None else None
        titolo["sottopunteggi"]["diversificazione"] = round(
            punteggio_diversificazione(media), 1)


# ---------------------------------------------------------------------------
# Salvataggi: SQLite, history.json, data.json
# ---------------------------------------------------------------------------

def salva_sqlite(titoli, giorno):
    """Snapshot e prezzi nel database locale financialtrend.db (non pubblicato)."""
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.execute("""CREATE TABLE IF NOT EXISTS snapshots (
            data TEXT NOT NULL, ticker TEXT NOT NULL,
            prezzo REAL, punteggio REAL,
            PRIMARY KEY (data, ticker))""")
        conn.execute("""CREATE TABLE IF NOT EXISTS prices (
            data TEXT NOT NULL, ticker TEXT NOT NULL,
            chiusura REAL, volume REAL,
            PRIMARY KEY (data, ticker))""")
        for t in titoli:
            conn.execute(
                "INSERT OR REPLACE INTO snapshots VALUES (?, ?, ?, ?)",
                (giorno, t["ticker"], t["prezzo"], t["punteggio"]))
            conn.executemany(
                "INSERT OR REPLACE INTO prices VALUES (?, ?, ?, ?)",
                [(d, t["ticker"], c, v) for d, c, v in t["_righe"][-400:]])
        conn.commit()
    finally:
        conn.close()


def aggiorna_history(titoli, giorno):
    """Aggiunge lo snapshot del giorno a history.json senza duplicati."""
    history = []
    if os.path.exists(HISTORY_PATH):
        try:
            with open(HISTORY_PATH, encoding="utf-8") as fh:
                history = json.load(fh)
        except (OSError, json.JSONDecodeError):
            history = []
    presenti = {(h["data"], h["ticker"]) for h in history}
    for t in titoli:
        chiave = (giorno, t["ticker"])
        if chiave not in presenti:
            history.append({"data": giorno, "ticker": t["ticker"],
                            "prezzo": t["prezzo"], "punteggio": t["punteggio"]})
    history.sort(key=lambda h: (h["data"], h["ticker"]))
    with open(HISTORY_PATH, "w", encoding="utf-8") as fh:
        json.dump(history, fh, ensure_ascii=False, indent=1)


# ---------------------------------------------------------------------------
# Programma principale
# ---------------------------------------------------------------------------

def main():
    with open(WATCHLIST_PATH, encoding="utf-8") as fh:
        config = json.load(fh)
    pesi = dict(PESI_DEFAULT)
    pesi.update(config.get("pesi", {}))

    titoli, errori = [], []
    # Download in parallelo (8 alla volta): con 60+ strumenti e feed notizie
    # il giro sequenziale sarebbe troppo lento per GitHub Actions.
    def _lavoro(voce):
        try:
            return voce, analizza_titolo(voce, pesi), None
        except Exception as exc:  # noqa: BLE001 - un titolo rotto non ferma gli altri
            return voce, None, exc
    with ThreadPoolExecutor(max_workers=8) as pool:
        for voce, titolo, exc in pool.map(_lavoro, config["titoli"]):
            if titolo is not None:
                titoli.append(titolo)
                print(f"OK   {voce['ticker']:8s} prezzo {titolo['prezzo']} "
                      f"({titolo['data_ultimo_prezzo']}, {titolo['fonte_prezzi']})")
            else:
                errori.append({"ticker": voce["ticker"], "errore": str(exc)})
                print(f"FAIL {voce['ticker']:8s} {exc}")

    if not titoli:
        print("Nessun titolo aggiornato: data.json NON viene sovrascritto.")
        return 1

    aggiungi_diversificazione(titoli)
    for t in titoli:
        t["punteggio"] = round(punteggio_totale(t["sottopunteggi"], pesi), 1)
    titoli.sort(key=lambda t: t["punteggio"], reverse=True)
    for posizione, t in enumerate(titoli, start=1):
        t["posizione"] = posizione

    oggi = date.today().isoformat()
    salva_sqlite(titoli, oggi)
    aggiorna_history(titoli, oggi)

    for t in titoli:  # via i campi interni prima di scrivere il JSON pubblico
        t.pop("_rendimenti_log", None)
        t.pop("_righe", None)

    output = {
        "progetto": "FinancialTrend",
        "aggiornato_il": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "data_snapshot": oggi,
        "disclaimer": DISCLAIMER,
        "pesi": pesi,
        "titoli": titoli,
        "errori": errori,
    }
    with open(DATA_PATH, "w", encoding="utf-8") as fh:
        json.dump(output, fh, ensure_ascii=False, indent=1)

    print(f"\nFinancialTrend aggiornato: {len(titoli)} titoli, {len(errori)} errori.")
    print("Classifica secondo i criteri dichiarati (non è una raccomandazione):")
    for t in titoli[:5]:
        print(f"  {t['posizione']:2d}. {t['ticker']:6s} punteggio {t['punteggio']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
