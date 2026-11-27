import { formatEuro } from "./formatters.js";
import { readVendorNames } from "./firebase-data.js";
import {
    db,
    collection,
    doc,
    getDocs,
    setDoc,
    deleteDoc,
    serverTimestamp,
    runTransaction,
    writeBatch
} from "./firebase-config.js";

// ---------------------------------------------------------------------------
// Anagrafiche
// ---------------------------------------------------------------------------
const VENDITORI_REGISTRATI = [
    "Antonio Attardi", "Davide Marino", "Fabio Magnago", "Gabriele Straniero", "Giuseppe Maresca",
    "Lamine Tall", "Francesco Cecchini", "Hajar Sadiq", "Sarah Cavedo", "Dardan Gashi",
    "Andrea Cerminare", "Benedetto Cavallo", "Morena Caccavo", "Studio Cian",
    "Luigino Poste Private", "Cristal Bar"
];

const PARTNER_REGISTRATI = ["Greenword", "Onova", "S4", "Union", "EKO", "WLD Impianti", "New costruction", "Vita Group", "GMC", "PROM UP"];

const GESTORI_REGISTRATI = [
    "A2A", "ACEA", "ALPERIA", "AUDAX", "AXPO", "COGEME", "DUFERCO", "EDISON", "ENEL", "ENEL DIGITAL", "ENGIE",
    "ESTRA", "FASTWEB", "FASTWEB ENERGIA", "GDE", "HERA", "IREN", "MAGIS", "ONOVA", "PLENITUDE", "S4", "SIMECOM",
    "SKY", "SORGENIA", "STREAM", "TIM", "UNION", "UNOENERGY", "UPENERGY", "VIVIENERGIA", "VODAFONE", "WIND"
];
const ALIAS_GESTORI = { MAGIX: "MAGIS", "VIVI ENERGIA": "VIVIENERGIA", WINDTRE: "WIND", "WIND TRE": "WIND" };

const PARTNER_GESTORI_COLLEGATI = {
    "GMC": ["PLENITUDE"],
    "PROM UP": ["A2A", "ENEL DIGITAL", "MAGIS", "SKY", "FASTWEB", "EDISON", "TIM", "WIND", "VODAFONE"]
};

const SERVIZI = ["Luce", "Gas", "Luce + Gas", "Fibra", "Mobile", "Fibra + Mobile", "TV", "Fotovoltaico", "Infissi", "Allarmi",
    "Depuratori", "Climatizzatore", "Caldaia", "Pompa di calore", "Wall box", "Altro"];

const STATI = ["Inserito", "In lavorazione", "OK", "KO", "Storno", "Pagato"];
const PAGAMENTI_PARTNER = ["Da incassare", "Incassato", "Non dovuto"];
const PAGAMENTI_VENDITORE = ["Da pagare", "Pagato", "Non dovuto"];

// Regola economica: Inserito, In lavorazione, OK e Pagato contano; lo storno si scala; il KO non conta.
const STATI_ECONOMICI = new Set(["Inserito", "In lavorazione", "OK", "Pagato", "Storno"]);

// ---------------------------------------------------------------------------
// Utilità
// ---------------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const UI = () => window.TopHouseUI || { toast: (m) => console.log(m), conferma: async (m) => window.confirm(m) };

function testo(v) { return String(v ?? "").trim(); }
function parseImporto(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    let t = testo(v).replace(/[€\s]/g, "");
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    const n = Number.parseFloat(t);
    return Number.isFinite(n) ? n : 0;
}
function arrotonda(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
function escapeHtml(v) {
    return testo(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}
function dataIt(iso) {
    const m = testo(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1].slice(2)}` : testo(iso);
}
function abbinaDaLista(valore, lista) {
    const pulito = testo(valore).toLowerCase();
    return lista.find((e) => e.toLowerCase() === pulito) || testo(valore);
}
function normalizzaGestore(g) {
    const up = testo(g).toUpperCase();
    return ALIAS_GESTORI[up] || abbinaDaLista(g, GESTORI_REGISTRATI);
}
function normalizzaPartner(partner) {
    const v = testo(partner).toLowerCase();
    if (v === "greenworld") return "Greenword";
    if (v === "new construction") return "New costruction";
    if (v === "wld") return "WLD Impianti";
    if (v === "vita group" || v === "vitagroup") return "Vita Group";
    if (v === "promup" || v === "prom up" || v === "prom-up") return "PROM UP";
    return abbinaDaLista(partner, PARTNER_REGISTRATI);
}

function normalizzaContratto(c, index = 0) {
    return {
        id: Number(c.id || index + 1),
        firestoreId: testo(c.firestoreId || c.localId || c.id || index + 1),
        localId: testo(c.localId || c.id || index + 1),
        dataInserimento: testo(c.dataInserimento),
        dataEsito: testo(c.dataEsito),
        nome: testo(c.nome),
        cognome: testo(c.cognome),
        venditore: abbinaDaLista(c.venditore, VENDITORI_REGISTRATI),
        partner: normalizzaPartner(c.partner),
        gestore: normalizzaGestore(c.gestore),
        servizio: testo(c.servizio),
        stato: testo(c.stato) || "Inserito",
        gettonePartner: parseImporto(c.gettonePartner),
        gettoneVenditore: parseImporto(c.gettoneVenditore),
        pagamentoPartner: testo(c.pagamentoPartner) || "Da incassare",
        pagamentoVenditore: testo(c.pagamentoVenditore) || "Da pagare",
        note: testo(c.note)
    };
}

function categoria(c) {
    const s = testo(c.servizio).toLowerCase().replace(/\s/g, "").replaceAll("_", "-");
    return ["luce", "gas", "luce+gas", "luce-gas", "lucegas"].includes(s) ? "Commodity" : "Extra Commodity";
}
function unita(c) {
    const s = testo(c.servizio).toLowerCase().replace(/\s/g, "");
    return ["luce+gas", "luce-gas", "lucegas"].includes(s) ? 2 : 1;
}
function segno(c) { return c.stato === "Storno" ? -1 : 1; }
function eEconomico(c) { return STATI_ECONOMICI.has(c.stato); }
function margine(c) { return eEconomico(c) ? segno(c) * (c.gettonePartner - c.gettoneVenditore) : 0; }
function sommaUnita(lista) { return lista.reduce((t, c) => t + unita(c), 0); }

// ---------------------------------------------------------------------------
// Stato
// ---------------------------------------------------------------------------
let contratti = [];
let contrattiCaricati = false;
let ultimoCaricamento = 0;
let salvataggioInCorso = false;
let venditoriAttivi = [...VENDITORI_REGISTRATI];
let venditoriTutti = [...VENDITORI_REGISTRATI];
const pendenti = new Map();      // id -> {stato, pagamentoPartner, pagamentoVenditore}
const selezionati = new Set();   // id
let ordinamento = leggiOrdinamento();
let doppioni = new Map();        // firestoreId -> [id...]
let idDoppi = new Map();         // id -> quante copie
let pianiModulo = null;          // modulo piani caricato su richiesta
let assegnazioniPiani = {};
let suggerimentoCorrente = null;
let formSporco = false;

const contractsCollection = collection(db, "contracts");
const form = $("contractForm");
const tbody = $("contractsBody");
const tfoot = $("contractsFoot");
const drawer = $("contractDrawer");
const backdrop = $("drawerBackdrop");

const filtri = {
    ricerca: $("searchInput"), mese: $("monthFilter"), venditore: $("vendorFilter"), partner: $("partnerFilter"),
    gestore: $("managerFilter"), categoria: $("categoryFilter"), stato: $("statusFilter"),
    pagPartner: $("paymentPartnerFilter"), pagVenditore: $("paymentVendorFilter"), controllo: $("checkFilter")
};

function leggiOrdinamento() {
    try { return JSON.parse(localStorage.getItem("th:ordinamento:contratti")) || { campo: "id", verso: -1 }; }
    catch (e) { return { campo: "id", verso: -1 }; }
}
function salvaOrdinamento() {
    try { localStorage.setItem("th:ordinamento:contratti", JSON.stringify(ordinamento)); } catch (e) { /* ignore */ }
}
function salvaCache() {
    try { localStorage.setItem("contrattiTopHouse", JSON.stringify(contratti)); } catch (e) { /* ignore */ }
}
function leggiCache() {
    try {
        const d = JSON.parse(localStorage.getItem("contrattiTopHouse"));
        return Array.isArray(d) ? d.map(normalizzaContratto) : [];
    } catch (e) { return []; }
}
function setStatus(msg, tipo = "") {
    const el = $("firebaseStatus");
    if (!el) return;
    el.textContent = msg;
    el.className = `firebase-status ${tipo}`.trim();
}

// Contratto con le modifiche in sospeso applicate (per mostrare la tabella coerente).
function vista(c) {
    const p = pendenti.get(c.firestoreId);
    return p ? { ...c, ...p } : c;
}

// ---------------------------------------------------------------------------
// Controlli automatici
// ---------------------------------------------------------------------------
function calcolaDoppioni() {
    const gruppi = new Map();
    contratti.forEach((c) => {
        const k = [c.nome, c.cognome].map((x) => testo(x).toLowerCase().replace(/\s+/g, " ")).join("|");
        if (k === "|") return;
        const chiave = `${k}|${testo(c.servizio).toLowerCase()}|${testo(c.gestore).toLowerCase()}`;
        if (!gruppi.has(chiave)) gruppi.set(chiave, []);
        gruppi.get(chiave).push(c);
    });
    doppioni = new Map();
    gruppi.forEach((lista) => {
        if (lista.length < 2) return;
        lista.forEach((c) => doppioni.set(c.firestoreId, lista.filter((x) => x !== c).map((x) => x.id)));
    });
    // Stesso numero di contratto salvato in due documenti diversi su Firebase.
    idDoppi = new Map();
    contratti.forEach((c) => { idDoppi.set(c.id, (idDoppi.get(c.id) || 0) + 1); });
    [...idDoppi.keys()].forEach((id) => { if (idDoppi.get(id) < 2) idDoppi.delete(id); });
}

function gettonePiano(c) {
    if (!pianiModulo || !pianiModulo.indice) return null;
    const piano = assegnazioniPiani[c.venditore];
    if (!["Oro", "Argento", "Bronzo"].includes(piano)) return null;
    const chiaveCache = `${piano}|${c.gestore}|${c.servizio}`;
    if (!pianiModulo.cache.has(chiaveCache)) {
        pianiModulo.cache.set(chiaveCache, pianiModulo.calcolaSync(piano, c.gestore, c.servizio));
    }
    return pianiModulo.cache.get(chiaveCache);
}

function avvisiContratto(c) {
    const a = [];
    if (idDoppi.has(c.id)) a.push({ tipo: "doppioni", testo: `Il contratto #${c.id} è salvato ${idDoppi.get(c.id)} volte su Firebase` });
    if (doppioni.has(c.firestoreId)) a.push({ tipo: "doppioni", testo: `Stesso cliente, servizio e gestore di #${doppioni.get(c.firestoreId).join(", #")}` });
    if ((c.stato === "OK" || c.stato === "Pagato") && !c.gettonePartner) a.push({ tipo: "gettoneMancante", testo: "Gettone partner mancante" });
    if (eEconomico(c) && c.gettoneVenditore > c.gettonePartner && c.gettonePartner > 0) a.push({ tipo: "margineNegativo", testo: "Il venditore prende più del partner" });
    const piano = gettonePiano(c);
    if (piano && c.gettoneVenditore && Math.abs(piano.valore - c.gettoneVenditore) > 0.01 && c.stato !== "KO") {
        a.push({ tipo: "pianoDiverso", testo: `Piano ${assegnazioniPiani[c.venditore]}: ${formatEuro(piano.valore)}` });
    }
    return a;
}

// ---------------------------------------------------------------------------
// Filtri
// ---------------------------------------------------------------------------
function corrispondeStato(c, f) {
    if (!f) return true;
    if (f === "__validi") return !["KO", "Storno"].includes(c.stato);
    if (f === "__attesa") return c.stato === "Inserito" || c.stato === "In lavorazione";
    if (f === "__okpagato") return c.stato === "OK" || c.stato === "Pagato";
    return c.stato === f;
}

function getListaFiltrata() {
    const ricerca = testo(filtri.ricerca.value).toLowerCase();
    const termini = ricerca.split(/\s+/).filter(Boolean);
    const f = Object.fromEntries(Object.entries(filtri).map(([k, el]) => [k, testo(el?.value)]));
    return contratti.map(vista).filter((c) => {
        if (f.mese && c.dataInserimento.slice(0, 7) !== f.mese) return false;
        if (f.venditore && c.venditore !== f.venditore) return false;
        if (f.partner && c.partner !== f.partner) return false;
        if (f.gestore && c.gestore !== f.gestore) return false;
        if (f.categoria && categoria(c) !== f.categoria) return false;
        if (!corrispondeStato(c, f.stato)) return false;
        if (f.pagPartner && c.pagamentoPartner !== f.pagPartner) return false;
        if (f.pagVenditore && c.pagamentoVenditore !== f.pagVenditore) return false;
        if (f.controllo && !avvisiContratto(c).some((a) => a.tipo === f.controllo)) return false;
        if (termini.length) {
            const contenuto = `#${c.id} ${c.id} ${c.nome} ${c.cognome} ${c.venditore} ${c.partner} ${c.gestore} ${c.servizio} ${c.stato} ${c.note}`.toLowerCase();
            if (!termini.every((t) => contenuto.includes(t))) return false;
        }
        return true;
    });
}

function valoreOrdinamento(c, campo) {
    if (campo === "cliente") return `${c.cognome} ${c.nome}`.toLowerCase();
    if (campo === "margine") return margine(c);
    const v = c[campo];
    return typeof v === "string" ? v.toLowerCase() : v;
}
function ordina(lista) {
    const { campo, verso } = ordinamento;
    return lista.sort((a, b) => {
        const x = valoreOrdinamento(a, campo), y = valoreOrdinamento(b, campo);
        if (x < y) return -1 * verso;
        if (x > y) return 1 * verso;
        return (a.id - b.id) * verso;
    });
}

function renderFiltriAttivi() {
    const box = $("activeFilters");
    const etichette = [];
    Object.entries(filtri).forEach(([k, el]) => {
        if (!el || !testo(el.value) || k === "ricerca") return;
        const testoOpz = el.tagName === "SELECT" ? el.options[el.selectedIndex]?.text : el.value;
        etichette.push(`<button type="button" class="th-chip" data-clear="${el.id}">${escapeHtml(testoOpz)} <span aria-hidden="true">✕</span></button>`);
    });
    if (testo(filtri.ricerca.value)) etichette.push(`<button type="button" class="th-chip" data-clear="searchInput">“${escapeHtml(filtri.ricerca.value)}” <span aria-hidden="true">✕</span></button>`);
    box.innerHTML = etichette.join("");
    box.hidden = etichette.length === 0;
}

// ---------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------
function opzioni(lista, valore) {
    const items = lista.includes(valore) || !valore ? lista : [...lista, valore];
    return items.map((v) => `<option${v === valore ? " selected" : ""}>${escapeHtml(v)}</option>`).join("");
}
function tono(v) {
    if (["OK", "Pagato", "Incassato"].includes(v)) return "positive";
    if (["KO", "Storno"].includes(v)) return "negative";
    if (["Inserito", "In lavorazione", "Da incassare", "Da pagare"].includes(v)) return "warning";
    return "neutral";
}

function rigaHtml(c) {
    const m = margine(c);
    const avvisi = avvisiContratto(c);
    const k = escapeHtml(c.firestoreId);
    const p = pendenti.get(c.firestoreId);
    const iniziali = (c.venditore.match(/\b\w/g) || []).slice(0, 2).join("").toUpperCase();
    return `
    <tr data-key="${k}" class="${p ? "row-changed" : ""} ${selezionati.has(c.firestoreId) ? "row-selected" : ""} ${c.stato === "KO" ? "row-ko" : ""}">
        <td class="col-check"><input type="checkbox" data-select="${k}" ${selezionati.has(c.firestoreId) ? "checked" : ""} aria-label="Seleziona contratto ${c.id}"></td>
        <td class="col-id">#${c.id}</td>
        <td class="nowrap">${escapeHtml(dataIt(c.dataInserimento))}${c.dataEsito ? `<small>esito ${escapeHtml(dataIt(c.dataEsito))}</small>` : ""}</td>
        <td class="col-client"><strong>${escapeHtml(c.cognome)}</strong> ${escapeHtml(c.nome)}
            ${avvisi.length ? `<span class="th-warn" title="${escapeHtml(avvisi.map((a) => a.testo).join(" · "))}">⚠</span>` : ""}</td>
        <td><span class="th-avatar">${escapeHtml(iniziali)}</span>${escapeHtml(c.venditore)}</td>
        <td>${escapeHtml(c.partner)}</td>
        <td>${escapeHtml(c.gestore)}</td>
        <td>${escapeHtml(c.servizio)}<small>${categoria(c) === "Commodity" ? "Commodity" : "Extra"}</small></td>
        <td><select class="quick-edit-select tone-${tono(c.stato)}" data-quick="stato" aria-label="Stato">${opzioni(STATI, c.stato)}</select></td>
        <td class="num">${formatEuro(c.gettonePartner)}</td>
        <td class="num">${formatEuro(c.gettoneVenditore)}</td>
        <td class="num ${m < 0 ? "neg" : ""}">${eEconomico(c) ? formatEuro(m) : "<span class='muted'>—</span>"}</td>
        <td><select class="quick-edit-select tone-${tono(c.pagamentoPartner)}" data-quick="pagamentoPartner" aria-label="Pagamento partner">${opzioni(PAGAMENTI_PARTNER, c.pagamentoPartner)}</select></td>
        <td><select class="quick-edit-select tone-${tono(c.pagamentoVenditore)}" data-quick="pagamentoVenditore" aria-label="Pagamento venditore">${opzioni(PAGAMENTI_VENDITORE, c.pagamentoVenditore)}</select></td>
        <td class="col-note" title="${escapeHtml(c.note)}">${escapeHtml(c.note)}</td>
        <td class="col-actions">
            <button type="button" class="th-icon-btn" data-edit="${k}" title="Modifica">✎</button>
            <button type="button" class="th-icon-btn danger" data-delete="${k}" title="Elimina">🗑</button>
        </td>
    </tr>`;
}

function renderContratti() {
    const lista = ordina(getListaFiltrata());
    const visibili = new Set(lista.map((c) => c.firestoreId));
    [...selezionati].forEach((id) => { if (!visibili.has(id)) selezionati.delete(id); });

    tbody.innerHTML = lista.length
        ? lista.map(rigaHtml).join("")
        : `<tr><td colspan="16" class="th-empty">${contrattiCaricati ? "Nessun contratto per i filtri selezionati." : "Caricamento contratti..."}</td></tr>`;

    const economici = lista.filter(eEconomico);
    const sp = economici.reduce((t, c) => t + segno(c) * c.gettonePartner, 0);
    const sv = economici.reduce((t, c) => t + segno(c) * c.gettoneVenditore, 0);
    tfoot.innerHTML = lista.length ? `
        <tr>
            <td></td><td colspan="8"><strong>${lista.length}</strong> contratti · <strong>${sommaUnita(lista)}</strong> unità</td>
            <td class="num">${formatEuro(sp)}</td><td class="num">${formatEuro(sv)}</td><td class="num">${formatEuro(sp - sv)}</td>
            <td colspan="4"></td>
        </tr>` : "";

    document.querySelectorAll("#contractsTable th[data-sort]").forEach((th) => {
        th.classList.toggle("sorted", th.dataset.sort === ordinamento.campo);
        th.dataset.dir = th.dataset.sort === ordinamento.campo ? (ordinamento.verso > 0 ? "▲" : "▼") : "";
    });

    aggiornaStatistiche(lista);
    renderFiltriAttivi();
    aggiornaSelezione();
    aggiornaPendenti();
}

function aggiornaStatistiche(lista) {
    const economici = lista.filter(eEconomico);
    const fatturato = economici.reduce((t, c) => t + segno(c) * c.gettonePartner, 0);
    const validi = lista.filter((c) => eEconomico(c) && c.stato !== "Storno");
    const okPagati = lista.filter((c) => c.stato === "OK" || c.stato === "Pagato");
    const attesa = lista.filter((c) => c.stato === "Inserito" || c.stato === "In lavorazione");
    const ko = lista.filter((c) => c.stato === "KO");
    const storni = lista.filter((c) => c.stato === "Storno");
    const daIncassare = economici.filter((c) => c.pagamentoPartner === "Da incassare").reduce((t, c) => t + segno(c) * c.gettonePartner, 0);
    const daPagareLista = economici.filter((c) => c.pagamentoVenditore === "Da pagare");
    const daPagare = daPagareLista.reduce((t, c) => t + segno(c) * c.gettoneVenditore, 0);
    const marg = economici.reduce((t, c) => t + margine(c), 0);
    const uValidi = sommaUnita(validi);
    const comm = sommaUnita(validi.filter((c) => categoria(c) === "Commodity"));
    const tot = sommaUnita(lista);
    const pct = (n) => (tot ? `${Math.round((n / tot) * 100)}% del totale` : " ");

    $("kpiFatturato").textContent = formatEuro(fatturato);
    $("kpiFatturatoSub").textContent = `${tot} unità inserite`;
    $("kpiValidi").textContent = uValidi;
    $("kpiValidiSub").textContent = `${comm} commodity · ${uValidi - comm} extra`;
    $("kpiOk").textContent = sommaUnita(okPagati);
    $("kpiOkSub").textContent = pct(sommaUnita(okPagati));
    $("kpiAttesa").textContent = sommaUnita(attesa);
    $("kpiKo").textContent = sommaUnita(ko);
    $("kpiKoSub").textContent = pct(sommaUnita(ko));
    $("kpiStorni").textContent = sommaUnita(storni);
    $("kpiStorniSub").textContent = storni.length ? `−${formatEuro(storni.reduce((t, c) => t + c.gettonePartner, 0))}` : " ";
    $("kpiIncassare").textContent = formatEuro(daIncassare);
    $("kpiIncassareSub").textContent = `${economici.filter((c) => c.pagamentoPartner === "Da incassare").length} pratiche`;
    $("kpiPagare").textContent = formatEuro(daPagare);
    $("kpiPagareSub").textContent = `${new Set(daPagareLista.filter((c) => c.gettoneVenditore).map((c) => c.venditore)).size} venditori`;
    $("kpiMargine").textContent = formatEuro(marg);
    $("kpiMargineSub").textContent = uValidi ? `${formatEuro(marg / uValidi)} medio per unità` : " ";
}

// ---------------------------------------------------------------------------
// Liste nei menu a tendina
// ---------------------------------------------------------------------------
function opzioniSelect(lista, primaVoce) {
    return `<option value="">${primaVoce}</option>` + lista.map((v) => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join("");
}
function riempi(select, lista, primaVoce) {
    const corrente = select.value;
    select.innerHTML = opzioniSelect(lista, primaVoce);
    if (corrente && !lista.includes(corrente)) select.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(corrente)}">${escapeHtml(corrente)}</option>`);
    select.value = corrente;
}
const unici = (arr) => [...new Set(arr.map(testo).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));

function popolaListe() {
    riempi(filtri.venditore, unici([...venditoriTutti, ...contratti.map((c) => c.venditore)]), "Tutti i venditori");
    riempi(filtri.partner, unici([...PARTNER_REGISTRATI, ...contratti.map((c) => c.partner)]), "Tutti i partner");
    riempi(filtri.gestore, unici([...GESTORI_REGISTRATI, ...contratti.map((c) => c.gestore)]), "Tutti i gestori");
    riempi($("venditore"), unici(venditoriAttivi), "Seleziona venditore");
    riempi($("partner"), unici([...PARTNER_REGISTRATI, ...contratti.map((c) => c.partner)]), "Seleziona partner");
    riempi($("servizio"), SERVIZI, "Seleziona servizio");
    aggiornaGestoriForm($("gestore").value);
}

function aggiornaGestoriForm(daMantenere = "") {
    const partner = testo($("partner").value);
    const lista = PARTNER_GESTORI_COLLEGATI[partner] || unici([...GESTORI_REGISTRATI, ...contratti.map((c) => c.gestore)]);
    const sel = $("gestore");
    sel.innerHTML = opzioniSelect(lista, "Seleziona gestore");
    const v = testo(daMantenere);
    if (v) {
        if (!lista.includes(v)) sel.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`);
        sel.value = v;
    } else if (PARTNER_GESTORI_COLLEGATI[partner]?.length === 1) {
        sel.value = lista[0];
    }
}

async function caricaVenditori() {
    try {
        const nomi = await readVendorNames(VENDITORI_REGISTRATI);
        venditoriAttivi = nomi.attivi;
        venditoriTutti = nomi.tutti;
    } catch (e) { console.warn("Elenco venditori non aggiornato", e); }
    popolaListe();
}

// ---------------------------------------------------------------------------
// Caricamento da Firebase (mai ricaricare la pagina: filtri e posizione restano)
// ---------------------------------------------------------------------------
async function caricaContrattiDaFirestore({ silenzioso = false } = {}) {
    if (!silenzioso) setStatus("Sincronizzazione con Firebase...", "");
    try {
        const snapshot = await getDocs(contractsCollection);
        contratti = snapshot.docs.map((d, i) => normalizzaContratto({ ...d.data(), firestoreId: d.id, localId: d.data().localId || d.id }, i));
        contrattiCaricati = true;
        ultimoCaricamento = Date.now();
        calcolaDoppioni();
        salvaCache();
        popolaListe();
        renderContratti();
        const ora = new Date().toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
        const copie = [...idDoppi.values()].reduce((t, n) => t + n - 1, 0);
        setStatus(`Online · ${contratti.length} contratti · aggiornato alle ${ora}` + (copie ? ` · ⚠ ${copie} copie doppie su Firebase (filtro “Possibili doppioni”)` : ""), "online");
    } catch (error) {
        console.error(error);
        if (!contratti.length) { contratti = leggiCache(); calcolaDoppioni(); renderContratti(); }
        setStatus("Firebase non raggiungibile: sto mostrando l'ultima copia salvata", "error");
    }
}

function aggiornaInMemoria(key, modifiche) {
    const i = contratti.findIndex((c) => c.firestoreId === key);
    if (i >= 0) contratti[i] = normalizzaContratto({ ...contratti[i], ...modifiche });
}

// ---------------------------------------------------------------------------
// Modifiche rapide in tabella + salvataggio di gruppo
// ---------------------------------------------------------------------------
function registraModifica(id, campo, valore) {
    const originale = contratti.find((c) => c.firestoreId === id);
    if (!originale) return;
    const p = { ...(pendenti.get(id) || {}), [campo]: valore };
    Object.keys(p).forEach((k) => { if (originale[k] === p[k]) delete p[k]; });
    if (Object.keys(p).length) pendenti.set(id, p); else pendenti.delete(id);
}

function aggiornaPendenti() {
    const bar = $("pendingBar");
    const n = pendenti.size;
    bar.hidden = n === 0;
    $("pendingText").textContent = `${n} ${n === 1 ? "contratto modificato" : "contratti modificati"} — non ancora salvati`;
    $("pendingSave").textContent = salvataggioInCorso ? "Salvataggio..." : `Salva ${n} ${n === 1 ? "modifica" : "modifiche"}`;
    $("pendingSave").disabled = salvataggioInCorso;
}

async function salvaPendenti() {
    if (!pendenti.size || salvataggioInCorso) return;
    salvataggioInCorso = true;
    aggiornaPendenti();
    const voci = [...pendenti.entries()];
    try {
        for (let i = 0; i < voci.length; i += 400) {
            const batch = writeBatch(db);
            voci.slice(i, i + 400).forEach(([id, mod]) => {
                batch.set(doc(db, "contracts", id), { ...mod, updatedAt: serverTimestamp() }, { merge: true });
            });
            await batch.commit();
        }
        voci.forEach(([id, mod]) => aggiornaInMemoria(id, mod));
        pendenti.clear();
        salvaCache();
        UI().toast(`${voci.length} ${voci.length === 1 ? "contratto aggiornato" : "contratti aggiornati"}`);
    } catch (e) {
        console.error(e);
        UI().toast("Salvataggio non riuscito: le modifiche sono ancora qui, riprova.", "error", 5000);
    } finally {
        salvataggioInCorso = false;
        renderContratti();
    }
}

// ---------------------------------------------------------------------------
// Selezione multipla e azioni di gruppo
// ---------------------------------------------------------------------------
function aggiornaSelezione() {
    const bar = $("bulkBar");
    const n = selezionati.size;
    bar.hidden = n === 0;
    $("bulkCount").textContent = `${n} ${n === 1 ? "selezionato" : "selezionati"}`;
    const sel = contratti.filter((c) => selezionati.has(c.firestoreId)).map(vista);
    const gp = sel.filter(eEconomico).reduce((t, c) => t + segno(c) * c.gettonePartner, 0);
    const gv = sel.filter(eEconomico).reduce((t, c) => t + segno(c) * c.gettoneVenditore, 0);
    $("bulkSum").textContent = n ? `Partner ${formatEuro(gp)} · Venditori ${formatEuro(gv)}` : "";
    const righe = [...tbody.querySelectorAll("input[data-select]")];
    const all = $("selectAll");
    all.checked = righe.length > 0 && righe.every((r) => r.checked);
    all.indeterminate = !all.checked && righe.some((r) => r.checked);
}

function applicaGruppo() {
    const mod = {};
    if ($("bulkStato").value) mod.stato = $("bulkStato").value;
    if ($("bulkPartner").value) mod.pagamentoPartner = $("bulkPartner").value;
    if ($("bulkVenditore").value) mod.pagamentoVenditore = $("bulkVenditore").value;
    if (!Object.keys(mod).length) { UI().toast("Scegli almeno uno tra stato, pagamento partner o pagamento venditore.", "info"); return; }
    selezionati.forEach((id) => Object.entries(mod).forEach(([k, v]) => registraModifica(id, k, v)));
    ["bulkStato", "bulkPartner", "bulkVenditore"].forEach((id) => { $(id).value = ""; });
    selezionati.clear();
    renderContratti();
    UI().toast("Modifiche pronte: premi “Salva” per confermarle.", "info");
}

// ---------------------------------------------------------------------------
// Pannello nuovo / modifica
// ---------------------------------------------------------------------------
function apriPannello() {
    drawer.classList.add("open");
    drawer.setAttribute("aria-hidden", "false");
    backdrop.hidden = false;
    document.body.classList.add("drawer-open");
    setTimeout(() => ($("editId").value ? $("stato") : $("dataInserimento")).focus(), 60);
}
async function chiudiPannello(forza = false) {
    if (!forza && formSporco && !(await UI().conferma("Hai modifiche non salvate nel contratto. Vuoi chiudere senza salvare?", { titolo: "Chiudere?", ok: "Chiudi senza salvare", pericolo: true }))) return;
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    backdrop.hidden = true;
    document.body.classList.remove("drawer-open");
    formSporco = false;
}

function resetForm() {
    form.reset();
    $("editId").value = "";
    $("percentualeVenditore").value = "manuale";
    $("dataInserimento").value = new Date().toISOString().slice(0, 10);
    aggiornaGestoriForm("");
    $("formTitle").textContent = "Nuovo contratto";
    $("formSubtitle").textContent = "Inserisci la pratica caricata dal venditore.";
    $("saveButton").textContent = "Salva contratto";
    $("saveAndNew").hidden = false;
    $("deleteFromForm").hidden = true;
    $("duplicateWarning").hidden = true;
    aggiornaSuggerimento();
    formSporco = false;
}

function nuovoContratto() {
    resetForm();
    const v = testo(filtri.venditore.value);
    if (v && venditoriAttivi.includes(v)) $("venditore").value = v;
    apriPannello();
}

function modificaContratto(key) {
    const c = contratti.find((x) => x.firestoreId === key);
    if (!c) return;
    const v = vista(c);
    form.reset();
    $("editId").value = c.firestoreId;
    $("dataInserimento").value = v.dataInserimento;
    $("dataEsito").value = v.dataEsito;
    $("nome").value = v.nome;
    $("cognome").value = v.cognome;
    const ven = $("venditore");
    if (v.venditore && ![...ven.options].some((o) => o.value === v.venditore)) ven.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(v.venditore)}">${escapeHtml(v.venditore)}</option>`);
    ven.value = v.venditore;
    const par = $("partner");
    if (v.partner && ![...par.options].some((o) => o.value === v.partner)) par.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(v.partner)}">${escapeHtml(v.partner)}</option>`);
    par.value = v.partner;
    aggiornaGestoriForm(v.gestore);
    const ser = $("servizio");
    if (v.servizio && ![...ser.options].some((o) => o.value === v.servizio)) ser.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(v.servizio)}">${escapeHtml(v.servizio)}</option>`);
    ser.value = v.servizio;
    $("stato").value = v.stato;
    $("gettonePartner").value = v.gettonePartner || "";
    $("gettoneVenditore").value = v.gettoneVenditore || "";
    $("percentualeVenditore").value = "manuale";
    $("pagamentoPartner").value = v.pagamentoPartner;
    $("pagamentoVenditore").value = v.pagamentoVenditore;
    $("note").value = v.note;
    $("formTitle").textContent = `Contratto #${c.id}`;
    $("formSubtitle").textContent = `${v.cognome} ${v.nome} · ${v.venditore}`;
    $("saveButton").textContent = "Aggiorna contratto";
    $("saveAndNew").hidden = true;
    $("deleteFromForm").hidden = false;
    controllaDoppioneForm();
    aggiornaSuggerimento();
    formSporco = false;
    apriPannello();
}

function datiForm() {
    return {
        dataInserimento: $("dataInserimento").value,
        dataEsito: $("dataEsito").value,
        nome: $("nome").value,
        cognome: $("cognome").value,
        venditore: $("venditore").value,
        partner: $("partner").value,
        gestore: $("gestore").value,
        servizio: $("servizio").value,
        stato: $("stato").value,
        gettonePartner: parseImporto($("gettonePartner").value),
        gettoneVenditore: parseImporto($("gettoneVenditore").value),
        pagamentoPartner: $("pagamentoPartner").value,
        pagamentoVenditore: $("pagamentoVenditore").value,
        note: $("note").value
    };
}

function controllaDoppioneForm() {
    const d = datiForm();
    const key = $("editId").value;
    const nome = testo(d.nome).toLowerCase(), cognome = testo(d.cognome).toLowerCase();
    const box = $("duplicateWarning");
    if (!nome || !cognome) { box.hidden = true; return; }
    const simili = contratti.filter((c) => c.firestoreId !== key && c.nome.toLowerCase() === nome && c.cognome.toLowerCase() === cognome);
    if (!simili.length) { box.hidden = true; return; }
    box.hidden = false;
    box.innerHTML = `⚠ Cliente già presente: ${simili.slice(0, 4).map((c) => `<a href="#" data-open="${escapeHtml(c.firestoreId)}">#${c.id}</a> ${escapeHtml(c.servizio)} ${escapeHtml(c.gestore)} (${escapeHtml(c.stato)})`).join(" · ")}`;
}

function contrattoPerFirestore(c) {
    return { ...normalizzaContratto(c), firestoreId: c.firestoreId, localId: c.localId, updatedAt: serverTimestamp() };
}

async function creaContrattoConNuovoId(dati) {
    const snapshot = await getDocs(contractsCollection);
    const idEsistenti = [...snapshot.docs.map((d) => Number(d.data().id || d.id) || 0), ...contratti.map((c) => c.id)];
    let candidato = Math.max(0, ...idEsistenti) + 1;
    return runTransaction(db, async (t) => {
        for (let tentativo = 0; tentativo < 25; tentativo += 1) {
            const ref = doc(db, "contracts", String(candidato));
            const esistente = await t.get(ref);
            if (!esistente.exists()) {
                const payload = contrattoPerFirestore({ ...dati, id: candidato, firestoreId: String(candidato), localId: String(candidato) });
                payload.createdAt = serverTimestamp();
                t.set(ref, payload);
                return candidato;
            }
            candidato += 1;
        }
        throw new Error("Nessun ID contratto libero trovato");
    });
}

async function salvaForm(e) {
    e.preventDefault();
    if (!contrattiCaricati) { UI().toast("Attendi il caricamento dei contratti prima di salvare.", "info"); return; }
    if (salvataggioInCorso) return;
    const mancanti = [...form.querySelectorAll("[required]")].filter((el) => !testo(el.value));
    form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
    if (mancanti.length) {
        mancanti.forEach((el) => el.classList.add("invalid"));
        mancanti[0].focus();
        UI().toast("Compila i campi evidenziati.", "error");
        return;
    }
    const nuovoDopo = e.submitter?.dataset.next === "new";
    const editKey = $("editId").value;
    const originale = editKey ? contratti.find((c) => c.firestoreId === editKey) : null;
    const editId = originale?.id || 0;
    const dati = datiForm();
    salvataggioInCorso = true;
    $("saveButton").disabled = true;
    $("saveAndNew").disabled = true;
    try {
        if (originale) {
            const firestoreId = originale.firestoreId;
            await setDoc(doc(db, "contracts", firestoreId), contrattoPerFirestore({ ...dati, id: editId, firestoreId, localId: originale.localId || firestoreId }), { merge: true });
            aggiornaInMemoria(firestoreId, dati);
            pendenti.delete(firestoreId);
            UI().toast(`Contratto #${editId} aggiornato`);
        } else {
            const nuovoId = await creaContrattoConNuovoId(dati);
            contratti.push(normalizzaContratto({ ...dati, id: nuovoId, firestoreId: String(nuovoId), localId: String(nuovoId) }));
            UI().toast(`Contratto #${nuovoId} salvato`);
        }
        calcolaDoppioni();
        salvaCache();
        popolaListe();
        renderContratti();
        formSporco = false;
        if (nuovoDopo) {
            const tieni = { venditore: dati.venditore, partner: dati.partner, dataInserimento: dati.dataInserimento };
            resetForm();
            $("venditore").value = tieni.venditore;
            $("partner").value = tieni.partner;
            aggiornaGestoriForm("");
            $("dataInserimento").value = tieni.dataInserimento;
            $("nome").focus();
        } else {
            await chiudiPannello(true);
        }
    } catch (error) {
        console.error(error);
        UI().toast("Errore Firebase: contratto non salvato. Riprova.", "error", 5000);
    } finally {
        salvataggioInCorso = false;
        $("saveButton").disabled = false;
        $("saveAndNew").disabled = false;
    }
}

async function eliminaContratto(key) {
    const c = contratti.find((x) => x.firestoreId === key);
    if (!c) return;
    const id = c.id;
    const ok = await UI().conferma(`Eliminare il contratto #${id} di ${c.cognome} ${c.nome} (${c.servizio} ${c.gestore})? L'operazione non si può annullare.`, { titolo: "Eliminare il contratto?", ok: "Elimina", pericolo: true });
    if (!ok) return;
    try {
        await deleteDoc(doc(db, "contracts", key));
        contratti = contratti.filter((x) => x.firestoreId !== key);
        pendenti.delete(key);
        selezionati.delete(key);
        calcolaDoppioni();
        salvaCache();
        renderContratti();
        if ($("editId").value === key) await chiudiPannello(true);
        UI().toast(`Contratto #${id} eliminato`);
    } catch (e) {
        console.error(e);
        UI().toast("Errore Firebase: contratto non eliminato.", "error");
    }
}

// ---------------------------------------------------------------------------
// Gettone dal piano compensi
// ---------------------------------------------------------------------------
async function caricaPiani() {
    try {
        const m = await import("./plans-data.js?v=4000");
        const [indice, assegnazioni] = await Promise.all([m.caricaIndice().catch(() => null), m.leggiAssegnazioni()]);
        assegnazioniPiani = assegnazioni || {};
        pianiModulo = {
            m, indice, cache: new Map(),
            calcolaSync(piano, gestore, servizio) {
                if (!indice) return null;
                const voci = m.pagineGestore(indice, piano, gestore).flatMap(m.vociPagina);
                const s = testo(servizio).toLowerCase().replace(/\s/g, "");
                const trova = (p) => {
                    const lista = voci.filter((v) => (!v.segmento || /residenziale/i.test(v.segmento)) && !/BUSINESS|PMI|CONDOMINI|BORSA/i.test(v.sezione) && new RegExp(`\\b${p}\\b`, "i").test(`${v.voce} ${v.sezione}`));
                    const g = lista.filter((v) => /^GETTONE$/i.test(v.colonna));
                    return g.length === 1 ? g[0] : (lista.length === 1 ? lista[0] : null);
                };
                if (s === "luce" || s === "gas") return trova(s);
                if (s === "luce+gas") { const l = trova("luce"), g = trova("gas"); return l && g ? { valore: l.valore + g.valore } : null; }
                return null;
            }
        };
        renderContratti();
        aggiornaSuggerimento();
    } catch (e) {
        console.warn("Piani compensi non disponibili", e);
    }
}

async function aggiornaSuggerimento() {
    const badge = $("planBadge"), box = $("planSuggest"), hint = $("planHint"), sel = $("planOffer");
    const venditore = $("venditore").value, gestore = $("gestore").value, servizio = $("servizio").value;
    box.hidden = true; badge.hidden = true; hint.textContent = ""; suggerimentoCorrente = null;
    if (!pianiModulo || !venditore) return;
    const piano = assegnazioniPiani[venditore];
    badge.hidden = !piano;
    badge.textContent = piano ? `Piano ${piano}` : "";
    badge.className = `th-plan-badge plan-${(piano || "").toLowerCase()}`;
    if (!piano) { hint.innerHTML = `Nessun piano assegnato a ${escapeHtml(venditore)}. <a href="piani.html#assegnazioni">Assegnalo</a>`; return; }
    if (!gestore) { hint.textContent = "Scegli il gestore per vedere il gettone del piano."; return; }
    let s;
    try { s = await pianiModulo.m.suggerimento(venditore, gestore, servizio); }
    catch (e) {
        hint.innerHTML = e?.name === "ChiaveMancante" || /Chiave/.test(e?.message) ? `Piani non ancora sbloccati. <a href="piani.html">Apri Piani compensi</a>` : "Piano non disponibile.";
        return;
    }
    // risposta arrivata dopo un cambio di campi: ignorala
    if (venditore !== $("venditore").value || gestore !== $("gestore").value || servizio !== $("servizio").value) return;
    suggerimentoCorrente = s;
    if (!s.voci.length) {
        hint.innerHTML = piano === "Personalizzato" || piano === "STD"
            ? `Nessuna tariffa ${escapeHtml(piano)} per ${escapeHtml(gestore)}. <a href="piani.html#personalizzati">Aggiungila</a>`
            : `${escapeHtml(gestore)} non è nel piano ${escapeHtml(piano)}.`;
        return;
    }
    sel.innerHTML = (s.consigliato ? `<option value="c">★ ${escapeHtml(s.consigliato.voce)} — ${formatEuro(s.consigliato.valore)}</option>` : `<option value="">Scegli la voce del piano…</option>`) +
        s.voci.map((v, i) => `<option value="${i}">${escapeHtml(v.sezione)} · ${escapeHtml(v.voce)}${/^GETTONE$/i.test(v.colonna) ? "" : ` (${escapeHtml(v.colonna)})`} — ${formatEuro(v.valore)}</option>`).join("");
    box.hidden = false;
    const attuale = parseImporto($("gettoneVenditore").value);
    if (s.consigliato) {
        if (!testo($("gettoneVenditore").value) && !$("editId").value) {
            $("gettoneVenditore").value = arrotonda(s.consigliato.valore);
            $("percentualeVenditore").value = "manuale";
            hint.textContent = `Compilato dal piano ${piano}: ${formatEuro(s.consigliato.valore)}.`;
        } else if (Math.abs(attuale - s.consigliato.valore) > 0.009) {
            hint.innerHTML = `<span class="warn">Il piano ${escapeHtml(piano)} prevede ${formatEuro(s.consigliato.valore)}</span> (ora: ${formatEuro(attuale)}).`;
        } else {
            hint.textContent = `✓ In linea con il piano ${piano}.`;
        }
    } else {
        hint.textContent = `${s.voci.length} voci nel piano ${piano} per ${gestore}: scegli quella giusta.`;
    }
}

function applicaVocePiano() {
    if (!suggerimentoCorrente) return;
    const v = $("planOffer").value;
    const voce = v === "c" ? suggerimentoCorrente.consigliato : suggerimentoCorrente.voci[Number(v)];
    if (!voce) { UI().toast("Scegli prima una voce del piano.", "info"); return; }
    $("gettoneVenditore").value = arrotonda(voce.valore);
    $("percentualeVenditore").value = "manuale";
    formSporco = true;
    $("planHint").textContent = `Gettone impostato dal piano: ${formatEuro(voce.valore)} (${voce.voce}).`;
}

// ---------------------------------------------------------------------------
// Export Excel (vero .xlsx)
// ---------------------------------------------------------------------------
function caricaScript(src) {
    return new Promise((res, rej) => {
        const s = document.createElement("script");
        s.src = src; s.onload = res; s.onerror = rej;
        document.head.appendChild(s);
    });
}
async function exportReport() {
    const lista = ordina(getListaFiltrata());
    if (!lista.length) { UI().toast("Nessun contratto da esportare con questi filtri.", "info"); return; }
    try {
        if (!window.XLSX) await caricaScript("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js");
        const righe = lista.map((c) => ({
            ID: c.id, "Data inserimento": c.dataInserimento, "Data esito": c.dataEsito, Nome: c.nome, Cognome: c.cognome,
            Venditore: c.venditore, Partner: c.partner, Gestore: c.gestore, Servizio: c.servizio, Categoria: categoria(c), Unità: unita(c),
            Stato: c.stato, "Gettone partner": c.gettonePartner, "Gettone venditore": c.gettoneVenditore, Margine: arrotonda(margine(c)),
            "Pagamento partner": c.pagamentoPartner, "Pagamento venditore": c.pagamentoVenditore, Note: c.note
        }));
        const wb = window.XLSX.utils.book_new();
        const ws = window.XLSX.utils.json_to_sheet(righe);
        ws["!cols"] = [6, 12, 12, 14, 16, 18, 14, 14, 12, 14, 6, 12, 12, 12, 10, 14, 16, 40].map((w) => ({ wch: w }));
        window.XLSX.utils.book_append_sheet(wb, ws, "Contratti");
        const mese = filtri.mese.value || "tutti";
        window.XLSX.writeFile(wb, `contratti-top-house-${mese}.xlsx`);
        UI().toast(`Esportati ${lista.length} contratti`);
    } catch (e) {
        console.error(e);
        UI().toast("Esportazione non riuscita (libreria Excel non raggiungibile).", "error");
    }
}

// ---------------------------------------------------------------------------
// Eventi
// ---------------------------------------------------------------------------
function collegaEventi() {
    Object.values(filtri).forEach((el) => {
        if (!el) return;
        el.addEventListener(el.tagName === "SELECT" ? "change" : "input", renderContratti);
    });
    $("resetFilters").addEventListener("click", () => {
        Object.entries(filtri).forEach(([k, el]) => { if (el && k !== "mese") el.value = ""; });
        renderContratti();
    });
    $("activeFilters").addEventListener("click", (e) => {
        const b = e.target.closest("[data-clear]");
        if (!b) return;
        const el = $(b.dataset.clear);
        el.value = "";
        el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
    });

    $("contractKpis").addEventListener("click", (e) => {
        const card = e.target.closest("[data-kpi]");
        if (!card) return;
        const mappa = {
            fatturato: () => { filtri.stato.value = ""; },
            validi: () => { filtri.stato.value = "__validi"; },
            ok: () => { filtri.stato.value = "__okpagato"; },
            lavorazione: () => { filtri.stato.value = "__attesa"; },
            ko: () => { filtri.stato.value = "KO"; },
            storno: () => { filtri.stato.value = "Storno"; },
            incassare: () => { filtri.pagPartner.value = "Da incassare"; filtri.stato.value = "__validi"; },
            pagare: () => { filtri.pagVenditore.value = "Da pagare"; filtri.stato.value = "__validi"; }
        };
        mappa[card.dataset.kpi]?.();
        [filtri.stato, filtri.pagPartner, filtri.pagVenditore].forEach((el) => el.dispatchEvent(new Event("change", { bubbles: true })));
        document.querySelector(".th-register").scrollIntoView({ behavior: "smooth", block: "start" });
    });

    document.querySelector("#contractsTable thead").addEventListener("click", (e) => {
        const th = e.target.closest("th[data-sort]");
        if (!th) return;
        const campo = th.dataset.sort;
        ordinamento = { campo, verso: ordinamento.campo === campo ? -ordinamento.verso : (["id", "dataInserimento", "gettonePartner", "gettoneVenditore", "margine"].includes(campo) ? -1 : 1) };
        salvaOrdinamento();
        renderContratti();
    });

    tbody.addEventListener("change", (e) => {
        const sel = e.target.closest("select[data-quick]");
        if (sel) {
            const id = sel.closest("tr").dataset.key;
            registraModifica(id, sel.dataset.quick, sel.value);
            sel.className = `quick-edit-select tone-${tono(sel.value)}`;
            sel.closest("tr").classList.toggle("row-changed", pendenti.has(id));
            aggiornaPendenti();
            aggiornaStatistiche(getListaFiltrata());
            return;
        }
        const chk = e.target.closest("input[data-select]");
        if (chk) {
            const id = chk.dataset.select;
            if (chk.checked) selezionati.add(id); else selezionati.delete(id);
            chk.closest("tr").classList.toggle("row-selected", chk.checked);
            aggiornaSelezione();
        }
    });
    let ultimoClick = null;
    tbody.addEventListener("click", (e) => {
        const chk = e.target.closest("input[data-select]");
        if (chk && e.shiftKey && ultimoClick != null) {
            // Shift+click: seleziona l'intervallo
            const righe = [...tbody.querySelectorAll("input[data-select]")];
            const a = righe.indexOf(ultimoClick), b = righe.indexOf(chk);
            righe.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((r) => {
                r.checked = chk.checked;
                const id = r.dataset.select;
                if (chk.checked) selezionati.add(id); else selezionati.delete(id);
                r.closest("tr").classList.toggle("row-selected", chk.checked);
            });
            aggiornaSelezione();
        }
        if (chk) { ultimoClick = chk; return; }
        const ed = e.target.closest("[data-edit]");
        if (ed) { modificaContratto(ed.dataset.edit); return; }
        const del = e.target.closest("[data-delete]");
        if (del) { eliminaContratto(del.dataset.delete); return; }
    });
    tbody.addEventListener("dblclick", (e) => {
        if (e.target.closest("select, input, button")) return;
        const tr = e.target.closest("tr[data-key]");
        if (tr) modificaContratto(tr.dataset.key);
    });
    $("selectAll").addEventListener("change", (e) => {
        tbody.querySelectorAll("input[data-select]").forEach((r) => {
            r.checked = e.target.checked;
            const id = r.dataset.select;
            if (e.target.checked) selezionati.add(id); else selezionati.delete(id);
            r.closest("tr").classList.toggle("row-selected", e.target.checked);
        });
        aggiornaSelezione();
    });
    $("bulkApply").addEventListener("click", applicaGruppo);
    $("bulkClear").addEventListener("click", () => { selezionati.clear(); renderContratti(); });
    $("pendingSave").addEventListener("click", salvaPendenti);
    $("pendingDiscard").addEventListener("click", async () => {
        if (await UI().conferma(`Annullare ${pendenti.size} modifiche non salvate?`, { ok: "Annulla modifiche", pericolo: true })) { pendenti.clear(); renderContratti(); }
    });

    $("newContractButton").addEventListener("click", nuovoContratto);
    $("refreshButton").addEventListener("click", () => {
        if (pendenti.size) { UI().toast("Salva o annulla prima le modifiche in sospeso.", "info"); return; }
        caricaContrattiDaFirestore();
    });
    $("exportButton").addEventListener("click", exportReport);

    form.addEventListener("submit", salvaForm);
    // Invio = "Salva contratto" (non "Salva e nuovo", che viene prima nel modulo).
    form.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !/TEXTAREA|BUTTON/.test(e.target.tagName)) { e.preventDefault(); form.requestSubmit($("saveButton")); }
    });
    form.addEventListener("input", (e) => { formSporco = true; e.target.classList?.remove("invalid"); });
    form.addEventListener("change", () => { formSporco = true; });
    $("drawerClose").addEventListener("click", () => chiudiPannello());
    $("cancelEditButton").addEventListener("click", () => chiudiPannello());
    backdrop.addEventListener("click", () => chiudiPannello());
    $("deleteFromForm").addEventListener("click", () => eliminaContratto($("editId").value));
    $("duplicateWarning").addEventListener("click", (e) => {
        const a = e.target.closest("[data-open]");
        if (!a) return;
        e.preventDefault();
        modificaContratto(a.dataset.open);
    });
    ["nome", "cognome"].forEach((id) => $(id).addEventListener("blur", controllaDoppioneForm));
    $("partner").addEventListener("change", () => { aggiornaGestoriForm(""); aggiornaSuggerimento(); });
    ["venditore", "gestore", "servizio"].forEach((id) => $(id).addEventListener("change", aggiornaSuggerimento));
    $("planApply").addEventListener("click", applicaVocePiano);
    $("gettonePartner").addEventListener("input", () => {
        const p = $("percentualeVenditore").value;
        if (p !== "manuale") $("gettoneVenditore").value = arrotonda(parseImporto($("gettonePartner").value) * Number(p) / 100);
    });
    $("percentualeVenditore").addEventListener("change", () => {
        const p = $("percentualeVenditore").value;
        if (p !== "manuale") $("gettoneVenditore").value = arrotonda(parseImporto($("gettonePartner").value) * Number(p) / 100);
    });
    $("gettoneVenditore").addEventListener("input", () => { $("percentualeVenditore").value = "manuale"; });

    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && drawer.classList.contains("open") && !document.querySelector(".th-confirm-backdrop")) chiudiPannello();
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            if (drawer.classList.contains("open")) form.requestSubmit($("saveButton"));
            else salvaPendenti();
        }
        if (e.key === "n" && !e.ctrlKey && !e.metaKey && !drawer.classList.contains("open") && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)) {
            e.preventDefault();
            nuovoContratto();
        }
    });
    window.addEventListener("beforeunload", (e) => {
        if (pendenti.size || (formSporco && drawer.classList.contains("open"))) { e.preventDefault(); e.returnValue = ""; }
    });
    // Tornando sulla scheda dopo un po', riallinea i dati senza toccare filtri e posizione.
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible" && !pendenti.size && !drawer.classList.contains("open") && Date.now() - ultimoCaricamento > 5 * 60 * 1000) {
            caricaContrattiDaFirestore({ silenzioso: true });
        }
    });
}

// ---------------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------------
contratti = leggiCache();
calcolaDoppioni();
popolaListe();
collegaEventi();
resetForm();
renderContratti();
setStatus(contratti.length ? "Copia locale mostrata · sincronizzazione in corso..." : "Caricamento contratti...", "");
caricaContrattiDaFirestore();
caricaVenditori();
caricaPiani();
if (new URLSearchParams(location.search).get("nuovo") === "1") {
    history.replaceState(null, "", location.pathname);
    nuovoContratto();
}
