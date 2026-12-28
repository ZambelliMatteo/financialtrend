"use strict";
/* FinancialTrend — dashboard: legge data.json e disegna classifica,
   dettaglio, grafici canvas e scenari statistici. Nessuna libreria esterna. */

const ETICHETTE = {
  andamento: "Andamento",
  trend: "Trend",
  stabilita: "Stabilità",
  rischio: "Rischio / drawdown",
  volumi: "Volumi / liquidità",
  notizie: "Notizie / sentiment",
  diversificazione: "Diversificazione",
};

let dati = null;
let categoriaAttiva = "Tutte";
let tickerSelezionato = null;

const $ = (id) => document.getElementById(id);

function esc(testo) {
  return String(testo ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function fmtPct(v, cifre = 1) {
  if (v === null || v === undefined) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(cifre)}%`;
}

function fmtPrezzo(v) {
  if (v === null || v === undefined) return "—";
  return `$${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function classeVariazione(v) {
  if (v === null || v === undefined) return "";
  return v >= 0 ? "su" : "giu";
}

async function carica() {
  try {
    const risposta = await fetch("data.json", { cache: "no-store" });
    if (!risposta.ok) throw new Error(`HTTP ${risposta.status}`);
    dati = await risposta.json();
  } catch (errore) {
    $("rankingList").innerHTML =
      `<p class="errori">Impossibile caricare data.json (${esc(errore.message)}). ` +
      `Esegui prima <code>python3 update_data.py</code>.</p>`;
    return;
  }
  const quando = new Date(dati.aggiornato_il);
  $("updatedAt").textContent = quando.toLocaleString("it-IT", {
    day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  $("disclaimerBox").textContent = dati.disclaimer;
  $("disclaimerFooter").textContent = dati.disclaimer;
  disegnaLegendaPesi();
  disegnaFiltri();
  disegnaClassifica();
  if (dati.errori && dati.errori.length) {
    const box = $("errorBox");
    box.hidden = false;
    box.textContent = "Titoli non aggiornati in questo giro: " +
      dati.errori.map((e) => e.ticker).join(", ");
  }
  if (dati.titoli.length) mostraDettaglio(dati.titoli[0].ticker);
}

function disegnaLegendaPesi() {
  const parti = Object.entries(dati.pesi)
    .map(([chiave, peso]) => `<b>${esc(ETICHETTE[chiave] || chiave)}</b> ${peso}%`);
  $("weightsLegend").innerHTML = "Pesi del punteggio: " + parti.join(" · ");
}

function disegnaFiltri() {
  const categorie = ["Tutte", ...new Set(dati.titoli.map((t) => t.categoria))];
  $("categoryFilters").innerHTML = categorie.map((c) =>
    `<button type="button" class="filtro${c === categoriaAttiva ? " attivo" : ""}" data-categoria="${esc(c)}">${esc(c)}</button>`
  ).join("");
  $("categoryFilters").querySelectorAll(".filtro").forEach((bottone) => {
    bottone.addEventListener("click", () => {
      categoriaAttiva = bottone.dataset.categoria;
      disegnaFiltri();
      disegnaClassifica();
    });
  });
}

function disegnaClassifica() {
  const ricerca = $("searchInput").value.trim().toLowerCase();
  const visibili = dati.titoli.filter((t) =>
    (categoriaAttiva === "Tutte" || t.categoria === categoriaAttiva) &&
    (!ricerca || t.ticker.toLowerCase().includes(ricerca) ||
     t.nome.toLowerCase().includes(ricerca)));
  $("rankingList").innerHTML = visibili.map((t) => `
    <button type="button" class="riga${t.ticker === tickerSelezionato ? " selezionata" : ""}" data-ticker="${esc(t.ticker)}">
      <span class="posizione">${t.posizione}</span>
      <span>
        <span class="nome">${esc(t.ticker)} · ${esc(t.nome)}</span>
        <span class="sotto" style="display:block">${esc(t.categoria)} · 12 mesi ${fmtPct(t.rendimenti_pct["12m"])} · volatilità ${t.volatilita_annualizzata_pct ?? "—"}%</span>
        <span class="mini-barra"><i style="width:${t.punteggio}%"></i></span>
      </span>
      <span class="prezzo"><b>${fmtPrezzo(t.prezzo)}</b><br>
        <span class="variazione ${classeVariazione(t.variazione_giorno_pct)}">${fmtPct(t.variazione_giorno_pct, 2)} oggi</span>
      </span>
      <span class="punteggio-chip"><b>${t.punteggio}</b><small>punteggio</small></span>
    </button>`).join("") ||
    `<p class="note">Nessun titolo corrisponde al filtro.</p>`;
  $("rankingList").querySelectorAll(".riga").forEach((riga) => {
    riga.addEventListener("click", () => mostraDettaglio(riga.dataset.ticker));
  });
}

function mostraDettaglio(ticker) {
  const t = dati.titoli.find((x) => x.ticker === ticker);
  if (!t) return;
  tickerSelezionato = ticker;
  disegnaClassifica();
  $("detailPanel").hidden = false;
  $("detailTitle").textContent = `${t.ticker} · ${t.nome}`;
  $("detailMeta").textContent =
    `${t.categoria} · ultimo prezzo ${fmtPrezzo(t.prezzo)} del ${t.data_ultimo_prezzo} · fonte ${t.fonte_prezzi}`;
  $("detailScore").textContent = t.punteggio;

  const indicatori = [
    ["Variazione oggi", fmtPct(t.variazione_giorno_pct, 2)],
    ["Rendimento 1 mese", fmtPct(t.rendimenti_pct["1m"])],
    ["Rendimento 3 mesi", fmtPct(t.rendimenti_pct["3m"])],
    ["Rendimento 6 mesi", fmtPct(t.rendimenti_pct["6m"])],
    ["Rendimento 12 mesi", fmtPct(t.rendimenti_pct["12m"])],
    ["Media mobile 50", fmtPrezzo(t.sma50)],
    ["Media mobile 200", fmtPrezzo(t.sma200)],
    ["RSI 14", t.rsi14 ?? "—"],
    ["Volatilità annua", t.volatilita_annualizzata_pct === null ? "—" : `${t.volatilita_annualizzata_pct}%`],
    ["Max drawdown 1 anno", fmtPct(t.max_drawdown_1a_pct)],
    ["Distanza dai massimi 52s", fmtPct(t.distanza_massimi_52s_pct)],
    ["Correlazione media", t.correlazione_media ?? "—"],
  ];
  $("indicatorsGrid").innerHTML = indicatori.map(([nome, valore]) =>
    `<div class="indicatore"><small>${esc(nome)}</small><b>${esc(valore)}</b></div>`).join("");

  disegnaGrafico(t);
  disegnaScenariNumeri(t);
  disegnaBarrePunteggio(t);

  $("newsList").innerHTML = t.notizie.length
    ? t.notizie.map((n) => `<li><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.titolo)}</a><small>${esc(n.data)}</small></li>`).join("")
    : `<li>Nessuna notizia disponibile in questo aggiornamento.</li>`;
  $("detailNotes").textContent = t.note && t.note.length ? "Note dati: " + t.note.join(" · ") : "";
}

function disegnaScenariNumeri(t) {
  const box = $("scenarioNumbers");
  if (!t.scenari) { box.innerHTML = ""; return; }
  const s = t.scenari;
  const righe = [
    ["pess", "Scenario pessimistico (p10)", s.pessimistico],
    ["base", "Scenario base (p50)", s.base],
    ["ott", "Scenario ottimistico (p90)", s.ottimistico],
  ];
  box.innerHTML = righe.map(([classe, nome, valori]) => `
    <div class="scenario ${classe}"><small>${nome}</small>
      <b>${fmtPrezzo(valori[3])}</b> a 3 mesi · <b>${fmtPrezzo(valori[6])}</b> a 6 mesi
    </div>`).join("");
}

function disegnaBarrePunteggio(t) {
  $("scoreBars").innerHTML = Object.keys(dati.pesi).map((chiave) => {
    const valore = t.sottopunteggi[chiave] ?? 50;
    return `<div class="barra-riga">
      <label><b>${esc(ETICHETTE[chiave] || chiave)}</b> · peso ${dati.pesi[chiave]}%</label>
      <span class="barra"><i style="width:${valore}%"></i></span>
      <span class="barra-valore">${valore}</span>
    </div>`;
  }).join("");
}

function disegnaGrafico(t) {
  const canvas = $("priceChart");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const margine = { sinistra: 64, destra: 18, sopra: 16, sotto: 34 };
  ctx.clearRect(0, 0, W, H);

  const storico = t.serie.map((p) => p.chiusura);
  const scenari = t.scenari;
  // Asse x: punti storici + 6 punti mensili futuri (ognuno ~21 sedute).
  const puntiFuturi = scenari ? 6 * 21 : 0;
  const totaleX = storico.length + puntiFuturi;
  const tutti = [...storico];
  if (scenari) tutti.push(...scenari.pessimistico, ...scenari.ottimistico);
  let min = Math.min(...tutti), max = Math.max(...tutti);
  const pad = (max - min) * 0.07 || 1;
  min -= pad; max += pad;

  const x = (i) => margine.sinistra + (i / Math.max(totaleX - 1, 1)) * (W - margine.sinistra - margine.destra);
  const y = (v) => margine.sopra + (1 - (v - min) / (max - min)) * (H - margine.sopra - margine.sotto);

  // Griglia e etichette prezzo
  ctx.font = "12px Inter, system-ui, sans-serif";
  for (let i = 0; i <= 4; i++) {
    const valore = min + (max - min) * (i / 4);
    const yy = y(valore);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath(); ctx.moveTo(margine.sinistra, yy); ctx.lineTo(W - margine.destra, yy); ctx.stroke();
    ctx.fillStyle = "#9aa6c7"; ctx.textAlign = "right";
    ctx.fillText(`$${valore.toFixed(0)}`, margine.sinistra - 8, yy + 4);
  }

  const ultimoX = storico.length - 1;
  if (scenari) {
    // Fascia scenari: poligono ottimistico avanti, pessimistico indietro.
    ctx.beginPath();
    scenari.ottimistico.forEach((v, mese) => {
      const xx = x(ultimoX + mese * 21), yy = y(v);
      if (mese === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
    });
    [...scenari.pessimistico].reverse().forEach((v, i) => {
      const mese = scenari.pessimistico.length - 1 - i;
      ctx.lineTo(x(ultimoX + mese * 21), y(v));
    });
    ctx.closePath();
    ctx.fillStyle = "rgba(139, 92, 246, 0.28)";
    ctx.fill();
    // Scenario base tratteggiato
    ctx.beginPath();
    ctx.setLineDash([7, 6]);
    scenari.base.forEach((v, mese) => {
      const xx = x(ultimoX + mese * 21), yy = y(v);
      if (mese === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
    });
    ctx.strokeStyle = "#e879f9"; ctx.lineWidth = 2.2; ctx.stroke();
    ctx.setLineDash([]);
    // Etichette mesi futuri
    ctx.fillStyle = "#9aa6c7"; ctx.textAlign = "center";
    [3, 6].forEach((mese) => ctx.fillText(`+${mese} mesi`, x(ultimoX + mese * 21), H - 10));
    // Linea "oggi"
    ctx.strokeStyle = "rgba(255,255,255,0.25)";
    ctx.beginPath(); ctx.moveTo(x(ultimoX), margine.sopra); ctx.lineTo(x(ultimoX), H - margine.sotto); ctx.stroke();
    ctx.fillStyle = "#9aa6c7";
    ctx.fillText("oggi", x(ultimoX), H - 10);
  }

  // Linea storica con gradiente neon
  const gradiente = ctx.createLinearGradient(margine.sinistra, 0, x(ultimoX), 0);
  gradiente.addColorStop(0, "#38bdf8");
  gradiente.addColorStop(0.6, "#818cf8");
  gradiente.addColorStop(1, "#34d399");
  ctx.beginPath();
  storico.forEach((v, i) => {
    if (i === 0) ctx.moveTo(x(i), y(v)); else ctx.lineTo(x(i), y(v));
  });
  ctx.strokeStyle = gradiente; ctx.lineWidth = 2.6; ctx.lineJoin = "round"; ctx.stroke();
  // Riempimento sotto la linea
  ctx.lineTo(x(ultimoX), H - margine.sotto);
  ctx.lineTo(x(0), H - margine.sotto);
  ctx.closePath();
  ctx.fillStyle = "rgba(56, 189, 248, 0.10)";
  ctx.fill();
  // Punto finale
  ctx.beginPath();
  ctx.arc(x(ultimoX), y(storico[ultimoX]), 4.5, 0, Math.PI * 2);
  ctx.fillStyle = "#34d399"; ctx.fill();
}

$("searchInput").addEventListener("input", disegnaClassifica);
carica();
