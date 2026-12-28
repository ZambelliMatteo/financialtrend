"use strict";
/* FinancialTrend — dashboard ad accesso libero, senza credenziali. */
const CHIAVE_PREFERENZE = "financialtrend_preferenze";
const CHIAVE_PREFERITI = "financialtrend_preferiti";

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
let vistaPrecedente = "top";
let exploreCategoria = "Tutte";
let exploreRevolut = false;
let exploreQuick = "migliori";
let preferiti = new Set();
let confronto = [];
let confrontoOrigine = "explore";
try { preferiti = new Set(JSON.parse(localStorage.getItem(CHIAVE_PREFERITI)) || []); } catch { preferiti = new Set(); }
function salvaPreferiti() {
  try { localStorage.setItem(CHIAVE_PREFERITI, JSON.stringify([...preferiti])); } catch {}
  const el = $("accountFavs"); if (el) el.textContent = preferiti.size;
}
function isFav(ticker) { return preferiti.has(ticker); }
function toggleFav(ticker) {
  if (preferiti.has(ticker)) preferiti.delete(ticker); else preferiti.add(ticker);
  salvaPreferiti();
}

const $ = (id) => document.getElementById(id);
/* Movimento ridotto se lo chiede il sistema o se Matteo ha spento
   "Animazioni e bolle" nelle Impostazioni. */
const motoRidotto = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
  document.documentElement.dataset.animations === "off";

/* Count-up elegante per punteggi: parte da 0 e arriva al valore finale
   in meno di un secondo; con prefers-reduced-motion mostra subito il valore. */
function animaNumeri(contenitore) {
  if (!contenitore) return;
  contenitore.querySelectorAll("[data-count]").forEach((el) => {
    const finale = Number(el.dataset.count);
    if (!Number.isFinite(finale) || motoRidotto()) {
      el.textContent = Number.isFinite(finale) ? finale.toFixed(1) : el.textContent;
      return;
    }
    const inizio = performance.now(), durata = 800;
    const passo = (ora) => {
      const t = Math.min((ora - inizio) / durata, 1);
      // easeOutBack delicato: supera appena il valore e si assesta (overshoot)
      const c = 0.9, u = t - 1;
      const morbido = 1 + (c + 1) * u * u * u + c * u * u;
      el.textContent = (finale * Math.min(morbido, 1.03)).toFixed(1);
      if (t < 1) requestAnimationFrame(passo);
    };
    requestAnimationFrame(passo);
  });
}

function esc(testo) {
  return String(testo ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
function fmtPct(v, cifre = 1) {
  if (v === null || v === undefined) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(cifre)}%`;
}
function fmtPrezzo(v, valuta = "USD") {
  if (v === null || v === undefined) return "—";
  const simbolo = { USD: "$", EUR: "€", GBP: "£" }[valuta] || "";
  const numero = v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return valuta === "EUR" ? `${numero} ${simbolo}` : `${simbolo}${numero}`;
}
function classeVariazione(v) {
  if (v === null || v === undefined || v === 0) return "neutro";
  return v > 0 ? "su" : "giu";
}
/* Percentuale colorata: verde se positiva, rossa se negativa, neutra a zero. */
function pctHtml(v, cifre = 1) {
  return `<span class="pct ${classeVariazione(v)}">${fmtPct(v, cifre)}</span>`;
}

/* ---------------- Preferenze (tema, font, accento, densità) ---------------- */
function caricaPreferenze() {
  try {
    return JSON.parse(localStorage.getItem(CHIAVE_PREFERENZE)) || {};
  } catch { return {}; }
}
function applicaPreferenze(pref) {
  const html = document.documentElement;
  // Valida le preferenze salvate (anche vecchie): valori ignoti -> predefiniti,
  // così tema e testo restano sempre coerenti e leggibili.
  const valida = (v, ammessi, def) => (ammessi.includes(v) ? v : def);
  html.dataset.theme = valida(pref.theme, ["light", "dark"], "light");
  html.dataset.font = valida(pref.font, ["small", "normal", "large"], "normal");
  html.dataset.accent = valida(pref.accent, ["blue", "green", "violet", "orange"], "blue");
  html.dataset.density = valida(pref.density, ["compact", "normal", "comfortable"], "normal");
  html.dataset.animations = valida(pref.animations, ["on", "off"], "on");
  document.querySelectorAll(".scelta").forEach((b) => {
    const valoreCorrente = pref[b.dataset.pref] ||
      { theme: "light", font: "normal", accent: "blue", density: "normal", revolutDefault: "off", animations: "on" }[b.dataset.pref];
    b.classList.toggle("attivo", b.dataset.value === valoreCorrente);
  });
  // Se il dettaglio è aperto, ridisegna il grafico con i nuovi colori.
  if (dati && tickerSelezionato && vistaAttiva === "detail") {
    const t = dati.titoli.find((x) => x.ticker === tickerSelezionato);
    if (t) disegnaGrafico(t);
  }
  if (dati && vistaAttiva === "compare") disegnaConfronto();
}
document.querySelectorAll(".scelta").forEach((b) => {
  b.addEventListener("click", () => {
    const pref = caricaPreferenze();
    pref[b.dataset.pref] = b.dataset.value;
    localStorage.setItem(CHIAVE_PREFERENZE, JSON.stringify(pref));
    applicaPreferenze(pref);
    if (b.dataset.pref === "revolutDefault" && dati) {
      soloRevolut = exploreRevolut = pref.revolutDefault === "on";
      sincronizzaBottoniRevolut(); disegnaClassifica(); disegnaEsplora();
    }
  });
});
$("resetPrefs").addEventListener("click", () => {
  try { localStorage.removeItem(CHIAVE_PREFERENZE); } catch {}
  soloRevolut = exploreRevolut = false; sincronizzaBottoniRevolut();
  applicaPreferenze({});
  if (dati) { disegnaClassifica(); disegnaEsplora(); }
});
function sincronizzaBottoniRevolut() {
  [["revolutFilter", soloRevolut], ["exploreRevolut", exploreRevolut]].forEach(([id, attivo]) => {
    const b = $(id); if (!b) return;
    b.classList.toggle("attivo", attivo); b.setAttribute("aria-pressed", String(attivo));
  });
}

/* ---------------- Navigazione fissa ---------------- */
function mostraVista(vista) {
  vistaAttiva = vista;
  $("viewTop").hidden = vista !== "top";
  $("viewExplore").hidden = vista !== "explore";
  $("viewWeight").hidden = vista !== "weight";
  $("viewDetail").hidden = vista !== "detail";
  $("viewCompare").hidden = vista !== "compare";
  $("viewSettings").hidden = vista !== "settings";
  $("viewAccount").hidden = vista !== "account";
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("attivo", b.dataset.view === vista ||
      (vista === "detail" && b.dataset.view === vistaPrecedente) ||
      (vista === "compare" && b.dataset.view === confrontoOrigine) ||
      (vista === "weight" && b.dataset.view === "top"));
  });
  const sezioneAttiva = document.querySelector(
    { top: "#viewTop", explore: "#viewExplore", weight: "#viewWeight", detail: "#viewDetail",
      compare: "#viewCompare", settings: "#viewSettings", account: "#viewAccount" }[vista]);
  if (sezioneAttiva && !motoRidotto()) {
    sezioneAttiva.classList.remove("vista-entrata");
    void sezioneAttiva.offsetWidth; // riavvia l'animazione di entrata
    sezioneAttiva.classList.add("vista-entrata");
  }
  aggiornaIndicatoreNav();
  window.scrollTo({ top: 0, behavior: motoRidotto() ? "auto" : "smooth" });
  if (vista === "detail" && dati && tickerSelezionato) {
    const t = dati.titoli.find((x) => x.ticker === tickerSelezionato);
    if (t) disegnaGrafico(t);
  }
  if (vista === "compare" && dati) disegnaConfronto();
}
function aggiornaIndicatoreNav() {
  // La posizione è calcolata in CSS (--nav-pos): l'indicatore resta sempre
  // contenuto dentro la barra, senza misure JS che possono sporgere.
  const pulsanti = [...document.querySelectorAll(".nav-btn")];
  const indicatore = document.querySelector(".nav-indicatore");
  if (!indicatore) return;
  const pos = Math.max(0, pulsanti.findIndex((b) => b.classList.contains("attivo")));
  indicatore.style.setProperty("--nav-pos", String(pos));
}
window.addEventListener("resize", aggiornaIndicatoreNav);
document.querySelectorAll(".nav-btn").forEach((b) => {
  b.addEventListener("click", () => mostraVista(b.dataset.view));
});
requestAnimationFrame(aggiornaIndicatoreNav);
$("backButton").addEventListener("click", () => mostraVista(vistaPrecedente || "top"));
$("weightBack").addEventListener("click", () => mostraVista("top"));
$("detailFav").addEventListener("click", () => {
  if (!tickerSelezionato) return;
  toggleFav(tickerSelezionato); aggiornaBottoneFav();
  const b = $("detailFav");
  b.classList.remove("pop"); void b.offsetWidth; b.classList.add("pop");
  if (dati) { disegnaClassifica(); disegnaEsplora(); }
});
function aggiornaBottoneFav() {
  const attivo = tickerSelezionato && isFav(tickerSelezionato);
  $("detailFav").textContent = attivo ? "★ Preferito" : "☆ Preferito";
  $("detailFav").setAttribute("aria-pressed", String(!!attivo));
  $("detailFav").classList.toggle("attivo", !!attivo);
}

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
  const prefIniziali = caricaPreferenze();
  soloRevolut = exploreRevolut = prefIniziali.revolutDefault === "on";
  sincronizzaBottoniRevolut();
  $("accountCount").textContent = dati.titoli.length;
  $("accountFavs").textContent = preferiti.size;
  $("accountUpdated").textContent = quando.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
  disegnaLegendaPesi();
  disegnaFooterPesi();
  disegnaFiltri();
  disegnaClassifica();
  disegnaFiltriEsplora();
  inizializzaConfronto();
  disegnaEsplora();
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
const SPIEGAZIONI_PESI = {
  andamento: { cosa: "Misura quanto il prezzo è salito o sceso negli ultimi 1, 3, 6 e 12 mesi.", calcolo: "I quattro rendimenti vengono pesati 20/30/30/20 e il risultato viene mappato su 0–100: circa -30% vale 0, circa +30% vale 100, 0% vale circa 50.", perche: "Mostra la direzione recente: strumenti in crescita da mesi ottengono più punti.", limiti: "Guarda solo al passato: una salita forte può rallentare o invertirsi, e non dice nulla sul valore dell'azienda.", esempio: "Rendimenti +2% (1m), +6% (3m), +10% (6m), +14% (12m) danno un composto vicino a +8%, cioè un sottopunteggio intorno a 63." },
  trend: { cosa: "Misura se il prezzo viaggia sopra o sotto le sue medie mobili a 50 e 200 giorni e se l'RSI è in una zona equilibrata.", calcolo: "Confronta prezzo/media 50, prezzo/media 200 e media 50/media 200; l'RSI tra 45 e 65 premia, gli estremi sotto 30 o sopra 75 penalizzano.", perche: "Aiuta a distinguere una tendenza ordinata da movimenti deboli o surriscaldati.", limiti: "Le medie mobili arrivano in ritardo rispetto ai cambi di direzione.", esempio: "Prezzo 5% sopra la media 50 e 10% sopra la media 200, RSI 58: sottopunteggio alto, circa 75–85." },
  stabilita: { cosa: "Misura quanto il prezzo oscilla: è la volatilità annualizzata dell'ultimo anno.", calcolo: "Deviazione standard dei rendimenti giornalieri riportata su base annua; volatilità circa 8% vale 95, circa 65% vale 5.", perche: "A parità di rendimento, oscillazioni più piccole sono più facili da sopportare e da pianificare.", limiti: "La volatilità passata non garantisce quella futura, specie dopo notizie importanti.", esempio: "Un ETF ampio con volatilità 15% ottiene circa 84; un titolo molto nervoso al 45% circa 36." },
  rischio: { cosa: "Misura le cadute: massima discesa dal picco nell'ultimo anno (drawdown) e distanza dai massimi a 52 settimane.", calcolo: "Drawdown vicino a 0% vale 100, -45% vale 5; distanza dai massimi 0% vale 90, -50% vale 15; media delle due parti.", perche: "Ricorda quanto si poteva perdere restando investiti nel periodo peggiore recente.", limiti: "È una fotografia dell'ultimo anno, non il massimo rischio possibile.", esempio: "Drawdown -8% e prezzo a -3% dai massimi: sottopunteggio circa 82." },
  volumi: { cosa: "Misura quanto è facile comprare/vendere: controvalore medio giornaliero e volume recente rispetto alla media.", calcolo: "Liquidità su scala logaritmica del controvalore medio (prezzo × volume), più un premio se il volume recente è tra 0,8 e 1,5 volte la media.", perche: "Strumenti liquidi hanno in genere spread più stretti e prezzi più affidabili.", limiti: "Volumi alti possono anche accompagnare giornate di panico o euforia.", esempio: "Controvalore medio di 500 milioni al giorno e volume recente normale: sottopunteggio sopra 90." },
  notizie: { cosa: "Misura il tono dei titoli delle notizie recenti dal feed RSS Yahoo Finance.", calcolo: "Conta parole positive e negative note nei titoli: sentiment da -1 a +1 mappato su 10–90; senza notizie vale 50 (neutro).", perche: "Dà un segnale debole e rapido sul clima intorno allo strumento.", limiti: "È un conteggio di parole, non un'analisi: può sbagliare ironia, contesto e importanza delle notizie.", esempio: "Tre titoli con parole positive e nessuno negativo: sentiment positivo, sottopunteggio verso 70–90." },
  diversificazione: { cosa: "Misura quanto lo strumento si muove insieme agli altri della watchlist (correlazione media).", calcolo: "Correlazione dei rendimenti giornalieri con ogni altro strumento, mediata; correlazione circa -0,2 vale 100, circa 0,95 vale 15.", perche: "Strumenti poco correlati tendono a non cadere tutti insieme, quindi bilanciano meglio un insieme.", limiti: "Dipende dalla composizione della watchlist e le correlazioni cambiano nei momenti di stress.", esempio: "Correlazione media 0,25: sottopunteggio circa 74; correlazione 0,85: circa 22." },
};
function disegnaLegendaPesi() {
  $("weightsLegend").innerHTML = `<span class="legenda-intro">Pesi del punteggio (tocca per la spiegazione):</span>` +
    pesiOrdinati().map((chiave) =>
      `<button type="button" class="peso-chip" data-peso="${esc(chiave)}"><b>${esc(ETICHETTE[chiave] || chiave)}</b> ${dati.pesi[chiave]}% <span aria-hidden="true">›</span></button>`).join("");
  $("weightsLegend").querySelectorAll(".peso-chip").forEach((b) =>
    b.addEventListener("click", () => mostraSpiegazionePeso(b.dataset.peso)));
}
function mostraSpiegazionePeso(chiave) {
  const sp = SPIEGAZIONI_PESI[chiave];
  if (!sp) return;
  $("weightKicker").textContent = `Peso nel punteggio: ${dati.pesi[chiave]}%`;
  $("weightTitle").textContent = ETICHETTE[chiave] || chiave;
  $("weightBody").innerHTML = [
    ["Cosa significa", sp.cosa], ["Come viene calcolata", sp.calcolo],
    ["Perché conta", sp.perche], ["Limiti da sapere", sp.limiti], ["Esempio", sp.esempio],
  ].map(([titolo, testo]) => `<div class="spiegazione-blocco"><h3>${esc(titolo)}</h3><p>${esc(testo)}</p></div>`).join("") +
    `<p class="secondario">Il sottopunteggio di questa voce vale 0–100 e pesa ${dati.pesi[chiave]}% nel punteggio totale. È un criterio dichiarato e modificabile in watchlist.json, non una raccomandazione.</p>`;
  mostraVista("weight");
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
  sincronizzaBottoniRevolut();
  if (dati) disegnaClassifica();
});

function sparklineHtml(t) {
  const punti = (t.serie || []).slice(-60).map((p) => p.chiusura).filter(Number.isFinite);
  if (punti.length < 2) return "";
  const min = Math.min(...punti), max = Math.max(...punti), range = max - min || 1;
  const coordinate = punti.map((v, i) =>
    `${(i / (punti.length - 1) * 100).toFixed(1)},${(29 - (v - min) / range * 26).toFixed(1)}`).join(" ");
  const colore = punti.at(-1) >= punti[0] ? "var(--verde)" : "var(--rosso)";
  return `<svg class="sparkline" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
    <polyline points="${coordinate}" fill="none" stroke="${colore}" stroke-width="2.4"
      stroke-linecap="round" stroke-linejoin="round" pathLength="100"></polyline></svg>`;
}
const CATEGORIE_BREVI = {
  "Big Tech e software": "Big Tech",
  "Finanza e pagamenti": "Finanza",
  "Semiconduttori": "Semiconduttori",
  "Internazionali": "Internazionali",
};
const categoriaBreve = (c) => CATEGORIE_BREVI[c] || c;
function rigaHtml(t, variante = "top", indice = 0) {
  const fav = isFav(t.ticker);
  const inConfronto = confronto.includes(t.ticker);
  const ritardo = Math.min(indice, 12) * 45;
  const classi = `riga riga-${variante}${variante === "top" && indice < 3 ? ` podio podio-${indice + 1}` : ""}` +
    `${t.ticker === tickerSelezionato ? " selezionata" : ""}${inConfronto ? " in-confronto" : ""}`;
  const stella = `<span class="fav-star${fav ? " attivo" : ""}" data-fav="${esc(t.ticker)}" role="button" aria-label="${fav ? "Togli dai preferiti" : "Aggiungi ai preferiti"} ${esc(t.ticker)}" title="Preferito">${fav ? "★" : "☆"}</span>`;
  const confrontoBtn = `<span class="compare-toggle${inConfronto ? " attivo" : ""}" data-compare="${esc(t.ticker)}" role="button" aria-pressed="${inConfronto}" aria-label="${inConfronto ? "Togli dal confronto" : "Aggiungi al confronto"} ${esc(t.ticker)}" title="Confronta">⇄</span>`;
  const badge = t.revolut ? '<span class="badge-revolut">Revolut</span>' : "";
  if (variante === "explore") {
    return `
    <button type="button" class="${classi}" style="--ritardo:${ritardo}ms" data-ticker="${esc(t.ticker)}" aria-label="Apri dettaglio ${esc(t.ticker)} ${esc(t.nome)}">
      ${logoHtml(t)}
      <span class="esplora-identita">
        <span class="nome"><span class="ticker">${esc(t.ticker)}</span><span class="nome-titolo">${esc(t.nome)}</span>${badge}</span>
        <span class="sotto secondario"><span class="categoria">${esc(categoriaBreve(t.categoria))}</span><span class="esplora-12m">12m ${pctHtml(t.rendimenti_pct["12m"])}</span></span>
      </span>
      <span class="esplora-valori">
        <b class="esplora-prezzo">${fmtPrezzo(t.prezzo, t.valuta)}</b>
        <span class="esplora-variazione">${pctHtml(t.variazione_giorno_pct, 2)}</span>
        <span class="esplora-punteggio" title="Punteggio secondo i criteri"><span data-count="${t.punteggio}">${t.punteggio}</span></span>
      </span>
      <span class="esplora-azioni">${confrontoBtn}${stella}</span>
    </button>`;
  }
  const medaglia = indice < 3 ? `<span class="medaglia" aria-label="Posizione ${indice + 1}">${indice + 1}</span>` : `<span class="posizione">${t.posizione}</span>`;
  return `
    <button type="button" class="${classi}" style="--ritardo:${ritardo}ms" data-ticker="${esc(t.ticker)}" aria-label="Apri dettaglio ${esc(t.ticker)} ${esc(t.nome)}">
      <span class="top-testa">
        ${medaglia}
        ${logoHtml(t)}
        <span class="riga-identita">
          <span class="nome"><span class="ticker">${esc(t.ticker)}</span><span class="nome-titolo">${esc(t.nome)}</span></span>
          <span class="sotto secondario"><span class="categoria">${esc(categoriaBreve(t.categoria))}</span>${badge}</span>
        </span>
        ${stella}
      </span>
      <span class="top-corpo">
        <span class="top-metriche">
          <span class="riga-metrica"><small>Prezzo</small><b>${fmtPrezzo(t.prezzo, t.valuta)}</b></span>
          <span class="riga-metrica"><small>Oggi</small>${pctHtml(t.variazione_giorno_pct, 2)}</span>
          <span class="riga-metrica"><small>12 mesi</small>${pctHtml(t.rendimenti_pct["12m"])}</span>
        </span>
        <span class="top-spark">${sparklineHtml(t)}<small>Ultimi 60 giorni</small></span>
        <span class="top-punteggio">
          <span class="punteggio-chip"><b data-count="${t.punteggio}">${t.punteggio}</b><small>punteggio</small></span>
          ${confrontoBtn}
        </span>
      </span>
      <span class="mini-barra"><i style="--valore:${t.punteggio}%"></i></span>
    </button>`;
}
function collegaRighe(contenitore) {
  sistemaLoghi(contenitore);
  animaNumeri(contenitore);
  contenitore.querySelectorAll(".riga").forEach((riga) => {
    riga.addEventListener("click", () => mostraDettaglio(riga.dataset.ticker));
  });
  contenitore.querySelectorAll("[data-compare]").forEach((toggle) => {
    toggle.addEventListener("click", (evento) => {
      evento.stopPropagation();
      alternaConfronto(toggle.dataset.compare);
    });
  });
  contenitore.querySelectorAll("[data-fav]").forEach((stella) => {
    stella.addEventListener("click", (evento) => {
      evento.stopPropagation();
      toggleFav(stella.dataset.fav);
      const attivo = isFav(stella.dataset.fav);
      stella.textContent = attivo ? "★" : "☆";
      stella.classList.toggle("attivo", attivo);
      stella.classList.remove("pop"); void stella.offsetWidth; stella.classList.add("pop");
      aggiornaBottoneFav();
      // Lascia finire il rimbalzo della stella, poi risincronizza le liste.
      setTimeout(() => { disegnaClassifica(); disegnaEsplora(); }, motoRidotto() ? 0 : 400);
    });
  });
}
function disegnaClassifica() {
  if (!dati) return;
  const visibili = dati.titoli.filter((t) =>
    (categoriaAttiva === "Tutte" || t.categoria === categoriaAttiva) &&
    (!soloRevolut || t.revolut)).slice(0, 10);
  $("rankingList").innerHTML = visibili.map((t, i) => rigaHtml(t, "top", i)).join("") ||
    `<p class="note">Nessun titolo corrisponde ai filtri.</p>`;
  collegaRighe($("rankingList"));
}

/* ---------------- Esplora: tutto il database ---------------- */
function disegnaFiltriEsplora() {
  const categorie = ["Tutte", ...new Set(dati.titoli.map((t) => t.categoria))];
  $("exploreCategories").innerHTML = categorie.map((c) =>
    `<button type="button" class="filtro${c === exploreCategoria ? " attivo" : ""}" data-categoria="${esc(c)}">${esc(c)}</button>`).join("");
  $("exploreCategories").querySelectorAll(".filtro").forEach((b) =>
    b.addEventListener("click", () => { exploreCategoria = b.dataset.categoria; disegnaFiltriEsplora(); disegnaEsplora(); }));
}
function disegnaEsplora() {
  if (!dati) return;
  const ricerca = $("exploreSearch").value.trim().toLowerCase();
  let visibili = dati.titoli.filter((t) =>
    (exploreCategoria === "Tutte" || t.categoria === exploreCategoria) &&
    (!exploreRevolut || t.revolut) &&
    (exploreQuick !== "preferiti" || isFav(t.ticker)) &&
    (!ricerca || t.ticker.toLowerCase().includes(ricerca) || t.nome.toLowerCase().includes(ricerca)));
  const ordina = $("exploreSort").value;
  const per = {
    punteggio: (a, b) => b.punteggio - a.punteggio,
    variazione: (a, b) => (b.variazione_giorno_pct ?? -999) - (a.variazione_giorno_pct ?? -999),
    rendimento12: (a, b) => (b.rendimenti_pct["12m"] ?? -999) - (a.rendimenti_pct["12m"] ?? -999),
    prezzo: (a, b) => (b.prezzo ?? 0) - (a.prezzo ?? 0),
    nome: (a, b) => a.nome.localeCompare(b.nome, "it"),
  };
  if (exploreQuick === "peggiori") visibili.sort((a, b) => a.punteggio - b.punteggio);
  else if (exploreQuick === "mossi") visibili.sort((a, b) =>
    Math.abs(b.variazione_giorno_pct ?? 0) - Math.abs(a.variazione_giorno_pct ?? 0));
  else visibili.sort(per[ordina] || per.punteggio);
  $("exploreCount").textContent = `${visibili.length} strumenti`;
  $("exploreList").innerHTML = visibili.map((t, i) => rigaHtml(t, "explore", i)).join("") ||
    `<p class="note">${exploreQuick === "preferiti" ? "Nessun preferito ancora: tocca la stella su uno strumento." : "Nessun titolo corrisponde ai filtri."}</p>`;
  collegaRighe($("exploreList"));
}
$("exploreSearch").addEventListener("input", () => disegnaEsplora());
$("exploreSort").addEventListener("change", () => disegnaEsplora());
$("exploreRevolut").addEventListener("click", () => {
  exploreRevolut = !exploreRevolut; sincronizzaBottoniRevolut(); disegnaEsplora();
});
$("exploreQuick").querySelectorAll("[data-quick]").forEach((b) =>
  b.addEventListener("click", () => {
    exploreQuick = b.dataset.quick;
    $("exploreQuick").querySelectorAll("[data-quick]").forEach((x) =>
      x.classList.toggle("attivo", x === b));
    disegnaEsplora();
  }));

/* ---------------- Confronto tra due strumenti ---------------- */
function titolo(ticker) { return dati?.titoli.find((t) => t.ticker === ticker); }
function aggiornaBarraConfronto() {
  const testo = $("compareSelectionText"), apri = $("compareOpen"), azzera = $("compareClear");
  if (!testo) return;
  testo.textContent = confronto.length === 0
    ? "Tocca ⇄ su due strumenti per confrontarli."
    : confronto.length === 1
      ? `${confronto[0]} selezionato: scegli il secondo strumento.`
      : `${confronto[0]} contro ${confronto[1]}: pronto.`;
  apri.disabled = confronto.length !== 2;
  azzera.hidden = confronto.length === 0;
}
function alternaConfronto(ticker) {
  if (confronto.includes(ticker)) confronto = confronto.filter((x) => x !== ticker);
  else {
    confronto.push(ticker);
    if (confronto.length > 2) confronto = confronto.slice(-2);
  }
  aggiornaBarraConfronto();
  if (dati) { disegnaClassifica(); disegnaEsplora(); }
}
function inizializzaConfronto() {
  if (!dati) return;
  if (confronto.length < 2) {
    const predefiniti = dati.titoli.slice(0, 2).map((t) => t.ticker);
    confronto = [...new Set([...confronto, ...predefiniti])].slice(0, 2);
    // La barra parte però da selezione esplicita: azzera i predefiniti visivi.
    confronto = [];
  }
  const opzioni = dati.titoli.map((t) =>
    `<option value="${esc(t.ticker)}">${esc(t.ticker)} · ${esc(t.nome)}</option>`).join("");
  $("compareSelectA").innerHTML = opzioni;
  $("compareSelectB").innerHTML = opzioni;
  aggiornaBarraConfronto();
}
function apriConfronto(origine = "explore") {
  if (!dati || confronto.length !== 2) return;
  confrontoOrigine = origine;
  $("compareSelectA").value = confronto[0];
  $("compareSelectB").value = confronto[1];
  mostraVista("compare");
}
$("compareOpen").addEventListener("click", () => apriConfronto("explore"));
$("compareClear").addEventListener("click", () => {
  confronto = []; aggiornaBarraConfronto();
  if (dati) { disegnaClassifica(); disegnaEsplora(); }
});
$("compareBack").addEventListener("click", () => mostraVista(confrontoOrigine || "explore"));
$("compareSwap").addEventListener("click", () => {
  confronto = [confronto[1], confronto[0]];
  $("compareSelectA").value = confronto[0];
  $("compareSelectB").value = confronto[1];
  aggiornaBarraConfronto(); disegnaConfronto();
});
[["compareSelectA", 0], ["compareSelectB", 1]].forEach(([id, indice]) => {
  $(id).addEventListener("change", () => {
    let scelto = $(id).value;
    if (scelto === confronto[1 - indice]) {
      const altro = dati.titoli.find((t) => t.ticker !== scelto);
      confronto[1 - indice] = altro.ticker;
      $(indice === 0 ? "compareSelectB" : "compareSelectA").value = altro.ticker;
    }
    confronto[indice] = scelto;
    aggiornaBarraConfronto();
    disegnaClassifica(); disegnaEsplora(); disegnaConfronto();
  });
});
$("detailCompare").addEventListener("click", () => {
  if (!tickerSelezionato) return;
  if (!confronto.includes(tickerSelezionato)) {
    confronto.push(tickerSelezionato);
    if (confronto.length > 2) confronto = confronto.slice(-2);
  }
  aggiornaBarraConfronto();
  if (confronto.length === 2) apriConfronto("explore");
  else mostraVista("explore");
});
function disegnaConfronto() {
  if (!dati || confronto.length !== 2) return;
  const a = titolo(confronto[0]), b = titolo(confronto[1]);
  if (!a || !b) return;
  const testa = (t, classe) => `<div class="confronto-testa ${classe}">${logoHtml(t)}
    <div><strong>${esc(t.ticker)}</strong><span>${esc(t.nome)}</span>
    <span class="secondario">${esc(t.categoria)}${t.revolut ? ' · <span class="badge-revolut">Revolut</span>' : ""}</span></div>
    <div class="confronto-punteggio"><b>${t.punteggio}</b><small>punteggio</small></div></div>`;
  $("compareHeads").innerHTML = testa(a, "strumento-a") + testa(b, "strumento-b");
  sistemaLoghi($("compareHeads"));
  $("compareLegend").innerHTML =
    `<span><i class="tratto confronto-a"></i> ${esc(a.ticker)} · ${esc(a.nome)}</span>` +
    `<span><i class="tratto confronto-b"></i> ${esc(b.ticker)} · ${esc(b.nome)}</span>`;
  disegnaGraficoConfronto(a, b);

  const pctScenario = (t, mesi, tipo) => t.scenari && t.prezzo
    ? (t.scenari[tipo][mesi] / t.prezzo - 1) * 100 : null;
  const prezzoScenario = (t, mesi, tipo) => t.scenari
    ? `${fmtPrezzo(t.scenari[tipo][mesi], t.valuta)} ${pctHtml(pctScenario(t, mesi, tipo))}` : "—";
  const righe = [
    ["Prezzo", fmtPrezzo(a.prezzo, a.valuta), fmtPrezzo(b.prezzo, b.valuta)],
    ["Variazione oggi", pctHtml(a.variazione_giorno_pct, 2), pctHtml(b.variazione_giorno_pct, 2)],
    ["Rendimento 1 mese", pctHtml(a.rendimenti_pct["1m"]), pctHtml(b.rendimenti_pct["1m"])],
    ["Rendimento 3 mesi", pctHtml(a.rendimenti_pct["3m"]), pctHtml(b.rendimenti_pct["3m"])],
    ["Rendimento 6 mesi", pctHtml(a.rendimenti_pct["6m"]), pctHtml(b.rendimenti_pct["6m"])],
    ["Rendimento 12 mesi", pctHtml(a.rendimenti_pct["12m"]), pctHtml(b.rendimenti_pct["12m"])],
    ["Punteggio totale", `<b>${a.punteggio}</b>`, `<b>${b.punteggio}</b>`],
    ...ORDINE_PESI.map((chiave) => [
      `${ETICHETTE[chiave]} (${dati.pesi[chiave]}%)`,
      esc(a.sottopunteggi[chiave] ?? "—"), esc(b.sottopunteggi[chiave] ?? "—"),
    ]),
    ["Volatilità annua", a.volatilita_annualizzata_pct === null ? "—" : `${a.volatilita_annualizzata_pct}%`,
      b.volatilita_annualizzata_pct === null ? "—" : `${b.volatilita_annualizzata_pct}%`],
    ["Max drawdown 1 anno", pctHtml(a.max_drawdown_1a_pct), pctHtml(b.max_drawdown_1a_pct)],
    ["Distanza dai massimi 52s", pctHtml(a.distanza_massimi_52s_pct), pctHtml(b.distanza_massimi_52s_pct)],
    ["RSI 14", esc(a.rsi14 ?? "—"), esc(b.rsi14 ?? "—")],
    ["Scenario base 3 mesi", prezzoScenario(a, 3, "base"), prezzoScenario(b, 3, "base")],
    ["Scenario base 6 mesi", prezzoScenario(a, 6, "base"), prezzoScenario(b, 6, "base")],
    ["Fascia scenari 6 mesi",
      `${fmtPrezzo(a.scenari?.pessimistico[6], a.valuta)} – ${fmtPrezzo(a.scenari?.ottimistico[6], a.valuta)}`,
      `${fmtPrezzo(b.scenari?.pessimistico[6], b.valuta)} – ${fmtPrezzo(b.scenari?.ottimistico[6], b.valuta)}`],
  ];
  $("compareTable").innerHTML =
    `<div class="confronto-riga confronto-intestazione" role="row"><span>Indicatore</span><span>${esc(a.ticker)}</span><span>${esc(b.ticker)}</span></div>` +
    righe.map(([nome, va, vb]) =>
      `<div class="confronto-riga" role="row"><span class="confronto-nome">${esc(nome)}</span><span>${va}</span><span>${vb}</span></div>`).join("");
}
function animaDisegnoGrafico(disegnaFrame) {
  if (motoRidotto()) { disegnaFrame(1); return; }
  const inizio = performance.now(), durata = 850;
  const passo = (ora) => {
    const t = Math.min((ora - inizio) / durata, 1);
    disegnaFrame(1 - Math.pow(1 - t, 3));
    if (t < 1) requestAnimationFrame(passo);
  };
  requestAnimationFrame(passo);
}
function disegnaGraficoConfronto(a, b) {
  animaDisegnoGrafico((progresso) => disegnaGraficoConfrontoFrame(a, b, progresso));
}
function disegnaGraficoConfrontoFrame(a, b, progresso = 1) {
  const canvas = $("compareChart"), ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const margine = { sinistra: 54, destra: 18, sopra: 18, sotto: 36 };
  const scuro = document.documentElement.dataset.theme === "dark";
  const coloreGriglia = scuro ? "rgba(255,255,255,0.14)" : "rgba(17,19,24,0.10)";
  const coloreTesto = scuro ? "#c3c9d4" : "#4b5563";
  const lunghezza = Math.min(a.serie.length, b.serie.length);
  const serieA = a.serie.slice(-lunghezza), serieB = b.serie.slice(-lunghezza);
  const norm = (serie) => serie.map((p) => p.chiusura / serie[0].chiusura * 100);
  const valoriA = norm(serieA), valoriB = norm(serieB);
  const tutti = [...valoriA, ...valoriB];
  let min = Math.min(...tutti), max = Math.max(...tutti);
  const pad = (max - min) * 0.08 || 1; min -= pad; max += pad;
  const x = (i) => margine.sinistra + i / Math.max(lunghezza - 1, 1) * (W - margine.sinistra - margine.destra);
  const y = (v) => margine.sopra + (1 - (v - min) / (max - min)) * (H - margine.sopra - margine.sotto);
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, margine.sinistra + (W - margine.sinistra) * progresso, H);
  ctx.clip();
  ctx.font = "12px system-ui, sans-serif";
  for (let i = 0; i <= 4; i++) {
    const valore = min + (max - min) * i / 4, yy = y(valore);
    ctx.strokeStyle = coloreGriglia;
    ctx.beginPath(); ctx.moveTo(margine.sinistra, yy); ctx.lineTo(W - margine.destra, yy); ctx.stroke();
    ctx.fillStyle = coloreTesto; ctx.textAlign = "right";
    ctx.fillText(valore.toFixed(0), margine.sinistra - 8, yy + 4);
  }
  // Linea 100 di partenza
  ctx.setLineDash([5, 5]); ctx.strokeStyle = coloreTesto;
  ctx.beginPath(); ctx.moveTo(margine.sinistra, y(100)); ctx.lineTo(W - margine.destra, y(100)); ctx.stroke();
  ctx.setLineDash([]);
  const linea = (valori, colore) => {
    ctx.beginPath();
    valori.forEach((v, i) => i === 0 ? ctx.moveTo(x(i), y(v)) : ctx.lineTo(x(i), y(v)));
    ctx.strokeStyle = colore; ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.stroke();
    ctx.beginPath(); ctx.arc(x(valori.length - 1), y(valori.at(-1)), 4.5, 0, Math.PI * 2);
    ctx.fillStyle = colore; ctx.fill();
  };
  linea(valoriA, "#2563eb");
  linea(valoriB, "#db2777");
  ctx.fillStyle = coloreTesto; ctx.textAlign = "left";
  ctx.fillText(serieA[0].data, margine.sinistra, H - 10);
  ctx.textAlign = "right";
  ctx.fillText(serieA.at(-1).data, W - margine.destra, H - 10);
  ctx.restore();
  $("compareChartNote").textContent =
    `Entrambe le serie partono da 100 il ${serieA[0].data}: ${a.ticker} arriva a ${valoriA.at(-1).toFixed(1)}, ${b.ticker} a ${valoriB.at(-1).toFixed(1)}. Normalizzazione descrittiva, non una previsione.`;
}

/* ---------------- Dettaglio ---------------- */
function mostraDettaglio(ticker) {
  const t = dati.titoli.find((x) => x.ticker === ticker);
  if (!t) return;
  tickerSelezionato = ticker;
  if (vistaAttiva === "top" || vistaAttiva === "explore") vistaPrecedente = vistaAttiva;
  aggiornaBottoneFav();
  disegnaClassifica(); disegnaEsplora();
  $("detailLogo").outerHTML = logoHtml(t, true).replace('class="logo-titolo logo-grande"', 'id="detailLogo" class="logo-titolo logo-grande"');
  sistemaLoghi($("detailPanel"));
  $("detailTitle").textContent = `${t.ticker} · ${t.nome}`;
  $("detailPrice").textContent = fmtPrezzo(t.prezzo, t.valuta);
  $("detailDayChange").innerHTML = pctHtml(t.variazione_giorno_pct, 2) +
    ' <span class="secondario">oggi</span>';
  $("detailMeta").textContent =
    `${t.categoria} · ultimo prezzo ${fmtPrezzo(t.prezzo, t.valuta)} del ${t.data_ultimo_prezzo} · fonte ${t.fonte_prezzi}`;
  $("detailRevolut").innerHTML = t.revolut
    ? `<span class="badge-revolut">Revolut</span> ${esc(t.nota_revolut || "Disponibilità indicativa su Revolut: verifica in app.")}`
    : esc(t.nota_revolut || "Non risulta acquistabile su Revolut per utente UE: verifica in app.");
  $("detailScore").dataset.count = t.punteggio; animaNumeri($("detailPanel"));

  const indicatori = [
    ["Variazione oggi", pctHtml(t.variazione_giorno_pct, 2), true],
    ["Rendimento 1 mese", pctHtml(t.rendimenti_pct["1m"]), false],
    ["Rendimento 3 mesi", pctHtml(t.rendimenti_pct["3m"]), false],
    ["Rendimento 6 mesi", pctHtml(t.rendimenti_pct["6m"]), false],
    ["Rendimento 12 mesi", pctHtml(t.rendimenti_pct["12m"]), true],
    ["Media mobile 50", esc(fmtPrezzo(t.sma50, t.valuta)), false],
    ["Media mobile 200", esc(fmtPrezzo(t.sma200, t.valuta)), false],
    ["RSI 14", esc(t.rsi14 ?? "—"), false],
    ["Volatilità annua", esc(t.volatilita_annualizzata_pct === null ? "—" : `${t.volatilita_annualizzata_pct}%`), false],
    ["Max drawdown 1 anno", pctHtml(t.max_drawdown_1a_pct), false],
    ["Distanza dai massimi 52s", pctHtml(t.distanza_massimi_52s_pct), false],
    ["Correlazione media", esc(t.correlazione_media ?? "—"), false],
  ];
  $("indicatorsGrid").innerHTML = indicatori.map(([nome, valoreHtml, principale]) =>
    `<div class="indicatore${principale ? " principale" : ""}"><small>${esc(nome)}</small><b>${valoreHtml}</b></div>`).join("");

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
  const pctDaOggi = (v) => t.prezzo ? (v / t.prezzo - 1) * 100 : null;
  box.innerHTML = righe.map(([classe, nome, valori]) => `
    <div class="scenario ${classe}"><small>${nome}</small>
      <b>${fmtPrezzo(valori[3], t.valuta)}</b> ${pctHtml(pctDaOggi(valori[3]))} <span class="secondario">a 3 mesi</span><br>
      <b>${fmtPrezzo(valori[6], t.valuta)}</b> ${pctHtml(pctDaOggi(valori[6]))} <span class="secondario">a 6 mesi</span>
    </div>`).join("");
}

function disegnaBarrePunteggio(t) {
  $("scoreBars").innerHTML = pesiOrdinati().map((chiave) => {
    const valore = t.sottopunteggi[chiave] ?? 50;
    return `<div class="barra-riga">
      <label><b>${esc(ETICHETTE[chiave] || chiave)}</b> · peso ${dati.pesi[chiave]}%</label>
      <span class="barra"><i style="--valore:${valore}%"></i></span>
      <span class="barra-valore">${valore}</span>
    </div>`;
  }).join("");
}

function disegnaGrafico(t) {
  animaDisegnoGrafico((progresso) => disegnaGraficoFrame(t, progresso));
}
function disegnaGraficoFrame(t, progresso = 1) {
  const canvas = $("priceChart");
  const ctx = canvas.getContext("2d");
  const W = canvas.width, H = canvas.height;
  const margine = { sinistra: 64, destra: 18, sopra: 16, sotto: 34 };
  const scuro = document.documentElement.dataset.theme === "dark";
  const coloreGriglia = scuro ? "rgba(255,255,255,0.14)" : "rgba(17,19,24,0.10)";
  const coloreTesto = scuro ? "#c3c9d4" : "#4b5563";
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, margine.sinistra + (W - margine.sinistra) * progresso, H);
  ctx.clip();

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
    ctx.fillText(`${({ USD: "$", EUR: "€", GBP: "£" }[t.valuta] || "")}${valore.toFixed(0)}`, margine.sinistra - 8, yy + 4);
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
  ctx.restore();
}

/* ---------------- Avvio ---------------- */
applicaPreferenze(caricaPreferenze());
carica();
