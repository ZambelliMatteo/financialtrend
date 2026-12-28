"use strict";
/* FinancialTrend — pagina di accesso separata (login.html).
   Credenziali corrette: sessione salvata e passaggio alla homepage.
   Credenziali errate: resta qui, mostra l'errore e lascia riprovare. */

const $ = (id) => document.getElementById(id);

// Applica tema/font/accento salvati, così il login ha lo stesso aspetto.
try {
  const pref = JSON.parse(localStorage.getItem("financialtrend_preferenze")) || {};
  const html = document.documentElement;
  html.dataset.theme = pref.theme || "light";
  html.dataset.font = pref.font || "normal";
  html.dataset.accent = pref.accent || "blue";
  html.dataset.density = pref.density || "normal";
} catch { /* preferenze non disponibili: valori predefiniti */ }

// Se la sessione è già attiva, vai dritto alla homepage.
if (window.FTAuth.utenteLoggato()) {
  window.location.replace("index.html");
}

$("loginForm").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const username = $("loginUsername").value.trim();
  const password = $("loginPassword").value;
  const bottone = $("loginButton");
  bottone.disabled = true;
  try {
    if (await window.FTAuth.credenzialiValide(username, password)) {
      $("loginError").hidden = true;
      window.FTAuth.salvaSessione(username);
      window.location.replace("index.html");
      return;
    }
    $("loginError").hidden = false;
    $("loginPassword").value = "";
    $("loginPassword").focus();
  } finally {
    bottone.disabled = false;
  }
});
