"use strict";
/* FinancialTrend — accesso condiviso tra login.html e index.html.
   Nel codice non ci sono credenziali in chiaro: solo l'hash SHA-256
   esadecimale della coppia "username:password", per il confronto.
   Nota: su un sito statico pubblico questa è solo una barriera visiva
   (hash e dati sono scaricabili); la protezione vera richiede
   autenticazione lato server. Vedi README. */
window.FTAuth = (() => {
  const HASH_ACCESSO = "d749431d14482e9943a329191a7e9398d346d998873fc473e4a1e876537ebdec";
  const CHIAVE_SESSIONE = "financialtrend_sessione";

  async function sha256Hex(testo) {
    const buffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(testo));
    return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function credenzialiValide(username, password) {
    return (await sha256Hex(`${username}:${password}`)) === HASH_ACCESSO;
  }

  function utenteLoggato() {
    try { return sessionStorage.getItem(CHIAVE_SESSIONE); } catch { return null; }
  }

  function salvaSessione(username) {
    try { sessionStorage.setItem(CHIAVE_SESSIONE, username); } catch { /* sessione non salvabile */ }
  }

  function cancellaSessione() {
    try { sessionStorage.removeItem(CHIAVE_SESSIONE); } catch { /* niente da rimuovere */ }
  }

  return { credenzialiValide, utenteLoggato, salvaSessione, cancellaSessione };
})();
