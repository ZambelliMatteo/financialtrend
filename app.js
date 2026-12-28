"use strict";
/* FinancialTrend — dashboard: login (solo hash SHA-256, nessuna credenziale
   in chiaro nel codice), classifica con loghi e filtro Revolut, dettaglio
   con grafico, impostazioni e navigazione fissa. Nessuna libreria esterna. */

// Hash SHA-256 esadecimale di "username:password". Le credenziali in chiaro
// non sono presenti in nessun file: qui c'è solo l'impronta per il confronto.
const HASH_ACCESSO = "d749431d14482e9943a329191a7e9398d346d998873fc473e4a1e876537ebdec";
const CHIAVE_SESSIONE = "financialtrend_sessione";
const CHIAVE_PREFERENZE = "financialtrend_preferenze";

const ETICHETTE = {
  andamento: "Andamento",
  trend: "Trend",
  stabilita: "Stabilità",
  rischio: "Rischio / drawdown",
  volumi: "Volumi / liquidità",
  notizie: "Notizie / sentiment",
  diversificazione: "Diversificazione",
};
const ORDINE_PESI = ["andamento", "trend", "stabilita", "rischio", "volumi", "notizie", "diversificazione"];

let dati = null;
let categoriaAttiva = "Tutte";
let soloRevolut = false;
let tickerSelezionato = null;
let vistaAttiva = "top";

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

/* ---------------- Preferenze (tema, font, accento, densità) ---------------- */
function caricaPreferenze() {
  try {
    return JSON.parse(localStorage.getItem(CHIAVE_PREFERENZE)) || {};
  } catch { return {}; }
}
function applicaPreferenze(pref) {
  const html = document.documentElement;
  html.dataset.theme = pref.theme || "light";
  html.dataset.font = pref.font || "normal";
  html.dataset.accent = pref.accent || "blue";
  html.dataset.density = pref.density || "normal";
  document.querySelectorAll(".scelta").forEach((b) => {
    const valoreCorrente = pref[b.dataset.pref] ||
      { theme: "light", font: "normal", accent: "blue", density: "normal" }[b.dataset.pref];
    b.classList.toggle("attivo", b.dataset.value === valoreCorrente);
  });
  // Se il dettaglio è aperto, ridisegna il grafico con i nuovi colori.
  if (dati && tickerSelezionato && vistaAttiva === "detail") {
    const t = dati.titoli.find((x) => x.ticker === tickerSelezionato);
    if (t) disegnaGrafico(t);
  }
}
document.querySelectorAll(".scelta").forEach((b) => {
  b.addEventListener("click", () => {
    const pref = caricaPreferenze();
    pref[b.dataset.pref] = b.dataset.value;
    localStorage.setItem(CHIAVE_PREFERENZE, JSON.stringify(pref));
    applicaPreferenze(pref);
  });
});

/* ---------------- Login (hash SHA-256, sessione per scheda) ---------------- */
async function sha256Hex(testo) {
  const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(testo));
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function utenteLoggato() {
  try { return sessionStorage.getItem(CHIAVE_SESSIONE); } catch { return null; }
}
function mostraApp(username) {
  $("loginView").hidden = true;
  $("appView").hidden = false;
  $("accountUsername").textContent = username;
  $("accountAvatar").textContent = (username || "?").trim().charAt(0).toUpperCase();
  if (!dati) carica();
}
$("loginForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const username = $("loginUsername").value.trim();
  const password = $("loginPassword").value;
  const hash = await sha256Hex(`${username}:${password}`);
  if (hash === HASH_ACCESSO) {
    $("loginError").hidden = true;
    $("loginPassword").value = "";
    try { sessionStorage.setItem(CHIAVE_SESSIONE, username); } catch { /* sessione non salvabile */ }
    mostraApp(username);
  } else {
    $("loginError").hidden = false;
    $("loginPassword").value = "";
    $("loginPassword").focus();
  }
});
$("logoutButton").addEventListener("click", () => {
  try { sessionStorage.removeItem(CHIAVE_SESSIONE); } catch { /* niente da rimuovere */ }
  $("appView").hidden = true;
  $("loginView").hidden = false;
  $("loginPassword").value = "";
});

/* ---------------- Navigazione fissa ---------------- */
function mostraVista(vista) {
  vistaAttiva = vista;
  $("viewTop").hidden = vista !== "top";
  $("viewDetail").hidden = vista !== "detail";
  $("viewSettings").hidden = vista !== "settings";
  $("viewAccount").hidden = vista !== "account";
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("attivo", b.dataset.view === vista ||
      (vista === "detail" && b.dataset.view === "top"));
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (vista === "detail" && dati && tickerSelezionato) {
    const t = dati.titoli.find((x) => x.ticker === tickerSelezionato);
    if (t) disegnaGrafico(t);
  }
}
document.querySelectorAll(".nav-btn").forEach((b) => {
  b.addEventListener("click", () => mostraVista(b.dataset.view));
});
$("backButton").addEventListener("click", () => mostraVista("top"));

/* ---------------- Loghi con fallback a iniziali ---------------- */
function logoHtml(t, grande = false) {
  const iniziali = esc(t.ticker.slice(0, 2));
  const dominio = (t.dominio || "").trim();
  const img = dominio
    ? `<img src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(dominio)}&sz=128" alt="" loading="lazy" onerror="this.remove()">`
    : "";
  return `<span class="logo-titolo${grande ? " logo-grande" : ""}" aria-hidden="true"><span class="iniziali">${iniziali}</span>${img}</span>`;
}
function sistemaLoghi(contenitore) {
  // Se il logo carica, nasconde le iniziali sotto; se fallisce, onerror lo rimuove.
  contenitore.querySelectorAll(".logo-titolo img").forEach((img) => {
    const nascondiIniziali = () => {
      const iniziali = img.parentElement.querySelector(".iniziali");
      if (iniziali) iniziali.style.display = "none";
    };
    if (img.complete && img.naturalWidth > 0) nascondiIniziali();
    else img.addEventListener("load", nascondiIniziali);
  });
}

/* ---------------- Dati e classifica ---------------- */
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
  disegnaFooterPesi();
  disegnaFiltri();
  disegnaClassifica();
  if (dati.errori && dati.errori.length) {
    const box = $("errorBox");
    box.hidden = false;
    box.textContent = "Titoli non aggiornati in questo giro: " +
      dati.errori.map((e) => e.ticker).join(", ");
  }
}

function pesiOrdinati() {
  return ORDINE_PESI.filter((k) => k in dati.pesi)
    .concat(Object.keys(dati.pesi).filter((k) => !ORDINE_PESI.includes(k)));
}
function disegnaLegendaPesi() {
  const parti = pesiOrdinati()
    .map((chiave) => `<b>${esc(ETICHETTE[chiave] || chiave)}</b> ${dati.pesi[chiave]}%`);
  $("weightsLegend").innerHTML = "Pesi del punteggio: " + parti.join(" · ");
}
function disegnaFooterPesi() {
  $("footerWeights").innerHTML =
    `<span><b>Pesi del punteggio</b></span>` +
    pesiOrdinati().map((chiave) =>
      `<span>${esc(ETICHETTE[chiave] || chiave)} <b>${dati.pesi[chiave]}%</b></span>`).join("");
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
$("revolutFilter").addEventListener("click", () => {
  soloRevolut = !soloRevolut;
  $("revolutFilter").classList.toggle("attivo", soloRevolut);
  $("revolutFilter").setAttribute("aria-pressed", String(soloRevolut));
  if (dati) disegnaClassifica();
});

function disegnaClassifica() {
  const ricerca = $("searchInput").value.trim().toLowerCase();
  const visibili = dati.titoli.filter((t) =>
    (categoriaAttiva === "Tutte" || t.categoria === categoriaAttiva) &&
    (!soloRevolut || t.revolut) &&
    (!ricerca || t.ticker.toLowerCase().includes(ricerca) ||
     t.nome.toLowerCase().includes(ricerca)));
  $("rankingList").innerHTML = visibili.map((t) => `
    <button type="button" class="riga${t.ticker === tickerSelezionato ? " selezionata" : ""}" data-ticker="${esc(t.ticker)}" aria-label="Apri dettaglio ${esc(t.ticker)} ${esc(t.nome)}">
      <span class="posizione">${t.posizione}</span>
      ${logoHtml(t)}
      <span>
        <span class="nome">${esc(t.ticker)} · ${esc(t.nome)}${t.revolut ? '<span class="badge-revolut">Revolut</span>' : ""}</span>
        <span class="sotto">${esc(t.categoria)} · 12 mesi ${fmtPct(t.rendimenti_pct["12m"])} · volatilità ${t.volatilita_annualizzata_pct ?? "—"}%</span>
        <span class="mini-barra"><i style="width:${t.punteggio}%"></i></span>
      </span>
      <span class="prezzo"><b>${fmtPrezzo(t.prezzo)}</b><br>
        <span class="variazione ${classeVariazione(t.variazione_giorno_pct)}">${fmtPct(t.variazione_giorno_pct, 2)} oggi</span>
      </span>
      <span class="punteggio-chip"><b>${t.punteggio}</b><small>punteggio</small></span>
    </button>`).join("") ||
    `<p class="note">Nessun titolo corrisponde ai filtri.</p>`;
  sistemaLoghi($("rankingList"));
  $("rankingList").querySelectorAll(".riga").forEach((riga) => {
    riga.addEventListener("click", () => mostraDettaglio(riga.dataset.ticker));
  });
}

/* ---------------- Dettaglio ---------------- */
function mostraDettaglio(ticker) {
  const t = dati.titoli.find((x) => x.ticker === ticker);
  if (!t) return;
  tickerSelezionato = ticker;
  disegnaClassifica();
  $("detailLogo").outerHTML = logoHtml(t, true).replace('class="logo-titolo logo-grande"', 'id="detailLogo" class="logo-titolo logo-grande"');
  sistemaLoghi($("detailPanel"));
  $("detailTitle").textContent = `${t.ticker} · ${t.nome}`;
  $("detailMeta").textContent =
    `${t.categoria} · ultimo prezzo ${fmtPrezzo(t.prezzo)} del ${t.data_ultimo_prezzo} · fonte ${t.fonte_prezzi}`;
  $("detailRevolut").innerHTML = t.revolut
    ? `<span class="badge-revolut">Revolut</span> ${esc(t.nota_revolut || "Disponibilità indicativa su Revolut: verifica in app.")}`
    : esc(t.nota_revolut || "Non risulta acquistabile su Revolut per utente UE: verifica in app.");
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

  disegnaScenariNumeri(t);
  disegnaBarrePunteggio(t);
  $("newsList").innerHTML = t.notizie.length
    ? t.notizie.map((n) => `<li><a href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.titolo)}</a><small>${esc(n.data)}</small></li>`).join("")
    : `<li>Nessuna notizia disponibile in questo aggiornamento.</li>`;
  $("detailNotes").textContent = t.note && t.note.length ? "Note dati: " + t.note.join(" · ") : "";
  mostraVista("detail");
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
  $("scoreBars").innerHTML = pesiOrdinati().map((chiave) => {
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
  const scuro = document.documentElement.dataset.theme === "dark";
  const coloreGriglia = scuro ? "rgba(255,255,255,0.14)" : "rgba(17,19,24,0.10)";
  const coloreTesto = scuro ? "#c3c9d4" : "#4b5563";
  ctx.clearRect(0, 0, W, H);

  const storico = t.serie.map((p) => p.chiusura);
  const scenari = t.scenari;
  const puntiFuturi = scenari ? 6 * 21 : 0;
  const totaleX = storico.length + puntiFuturi;
  const tutti = [...storico];
  if (scenari) tutti.push(...scenari.pessimistico, ...scenari.ottimistico);
  let min = Math.min(...tutti), max = Math.max(...tutti);
  const pad = (max - min) * 0.07 || 1;
  min -= pad; max += pad;

  const x = (i) => margine.sinistra + (i / Math.max(totaleX - 1, 1)) * (W - margine.sinistra - margine.destra);
  const y = (v) => margine.sopra + (1 - (v - min) / (max - min)) * (H - margine.sopra - margine.sotto);

  ctx.font = "12px system-ui, sans-serif";
  for (let i = 0; i <= 4; i++) {
    const valore = min + (max - min) * (i / 4);
    const yy = y(valore);
    ctx.strokeStyle = coloreGriglia;
    ctx.beginPath(); ctx.moveTo(margine.sinistra, yy); ctx.lineTo(W - margine.destra, yy); ctx.stroke();
    ctx.fillStyle = coloreTesto; ctx.textAlign = "right";
    ctx.fillText(`$${valore.toFixed(0)}`, margine.sinistra - 8, yy + 4);
  }

  const ultimoX = storico.length - 1;
  if (scenari) {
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
    ctx.fillStyle = "rgba(124, 58, 237, 0.25)";
    ctx.fill();
    ctx.beginPath();
    ctx.setLineDash([7, 6]);
    scenari.base.forEach((v, mese) => {
      const xx = x(ultimoX + mese * 21), yy = y(v);
      if (mese === 0) ctx.moveTo(xx, yy); else ctx.lineTo(xx, yy);
    });
    ctx.strokeStyle = "#db2777"; ctx.lineWidth = 2.4; ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = coloreTesto; ctx.textAlign = "center";
    [3, 6].forEach((mese) => ctx.fillText(`+${mese} mesi`, x(ultimoX + mese * 21), H - 10));
    ctx.strokeStyle = coloreGriglia;
    ctx.beginPath(); ctx.moveTo(x(ultimoX), margine.sopra); ctx.lineTo(x(ultimoX), H - margine.sotto); ctx.stroke();
    ctx.fillStyle = coloreTesto;
    ctx.fillText("oggi", x(ultimoX), H - 10);
  }

  // Linea storica colorata: verde se l'anno è positivo, rossa se negativo.
  const positivo = storico[ultimoX] >= storico[0];
  const coloreLinea = positivo ? "#059669" : "#dc2626";
  ctx.beginPath();
  storico.forEach((v, i) => {
    if (i === 0) ctx.moveTo(x(i), y(v)); else ctx.lineTo(x(i), y(v));
  });
  ctx.strokeStyle = coloreLinea; ctx.lineWidth = 2.8; ctx.lineJoin = "round"; ctx.stroke();
  ctx.lineTo(x(ultimoX), H - margine.sotto);
  ctx.lineTo(x(0), H - margine.sotto);
  ctx.closePath();
  ctx.fillStyle = positivo ? "rgba(5, 150, 105, 0.12)" : "rgba(220, 38, 38, 0.12)";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x(ultimoX), y(storico[ultimoX]), 4.5, 0, Math.PI * 2);
  ctx.fillStyle = coloreLinea; ctx.fill();
}

/* ---------------- Avvio ---------------- */
$("searchInput").addEventListener("input", () => { if (dati) disegnaClassifica(); });
applicaPreferenze(caricaPreferenze());
const sessione = utenteLoggato();
if (sessione) mostraApp(sessione);
