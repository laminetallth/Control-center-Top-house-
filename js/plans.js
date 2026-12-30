import { formatEuro } from "./formatters.js";
import { readVendorNames, readCollection } from "./firebase-data.js";
import {
    caricaIndice, immaginePagina, impostaChiave, leggiAssegnazioni, salvaAssegnazione,
    leggiTariffePersonalizzate, salvaTariffaPersonalizzata, eliminaTariffaPersonalizzata,
    chiaveGestore, importo, TUTTI_I_PIANI, PIANI_TABELLARI
} from "./plans-data.js?v=4000";

const $ = (id) => document.getElementById(id);
const UI = () => window.TopHouseUI;
const esc = (v) => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

let indice = null;
let assegnazioni = {};
let tariffe = [];
let venditori = [];
let tab = "oro";
let gestoreSel = localStorage.getItem("th:piani:gestore") || "";

// ---------- Navigazione ----------
function leggiTab() {
    const h = (location.hash || "#oro").slice(1).toLowerCase();
    return ["oro", "argento", "bronzo", "confronta", "assegnazioni", "personalizzati"].includes(h) ? h : "oro";
}
function pianoDaTab(t) { return { oro: "Oro", argento: "Argento", bronzo: "Bronzo" }[t] || "Oro"; }

function mostra() {
    tab = leggiTab();
    document.querySelectorAll("#planTabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
    const tabellare = ["oro", "argento", "bronzo", "confronta"].includes(tab);
    $("planView").hidden = !tabellare || !indice;
    $("assignView").hidden = tab !== "assegnazioni";
    $("customView").hidden = tab !== "personalizzati";
    $("planSearch").hidden = !tabellare;
    if (tabellare && indice) renderPiano();
    if (tab === "assegnazioni") renderAssegnazioni();
    if (tab === "personalizzati") renderPersonalizzati();
}

// ---------- Elenco gestori ----------
function gruppiGestori(piano) {
    const pagine = indice.piani[piano] || [];
    const mappa = new Map();
    pagine.forEach((p) => {
        const k = `${p.gestore}|${p.segmento}`;
        if (!mappa.has(k)) mappa.set(k, { chiave: k, gestore: p.gestore, ambito: p.ambito, segmento: p.segmento, pagine: [] });
        mappa.get(k).pagine.push(p);
    });
    return [...mappa.values()];
}

function corrispondeRicerca(g, q) {
    if (!q) return true;
    const testo = [g.gestore, g.segmento, g.ambito, ...g.pagine.flatMap((p) => p.sezioni.flatMap((s) => [s.titolo, ...s.righe.map((r) => r[0])]))].join(" ").toLowerCase();
    return q.split(/\s+/).every((t) => testo.includes(t));
}

function renderRail(gruppi) {
    const q = $("planSearch").value.trim().toLowerCase();
    const visibili = gruppi.filter((g) => corrispondeRicerca(g, q));
    if (!visibili.some((g) => g.chiave === gestoreSel)) gestoreSel = visibili[0]?.chiave || "";
    const perAmbito = {};
    visibili.forEach((g) => { (perAmbito[g.ambito] ||= []).push(g); });
    $("planRail").innerHTML = Object.entries(perAmbito).map(([ambito, lista]) => `
        <h4>${esc(ambito)}</h4>
        ${lista.map((g) => `<button type="button" class="th-rail-item ${g.chiave === gestoreSel ? "active" : ""}" data-g="${esc(g.chiave)}">
            <strong>${esc(g.gestore)}</strong><small>${esc(g.segmento)}</small></button>`).join("")}
    `).join("") || `<p class="muted">Nessun gestore trovato.</p>`;
    return visibili.find((g) => g.chiave === gestoreSel);
}

function evidenzia(t, q) {
    // Evidenzio sul testo originale e poi lo proteggo: prima una seconda parola cercata
    // poteva finire dentro il tag <mark> appena inserito e rompere la pagina.
    const parole = String(q || "").split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!parole.length) return esc(t);
    return String(t ?? "").split(new RegExp(`(${parole.join("|")})`, "ig"))
        .map((pezzo, i) => (i % 2 ? `<mark>${esc(pezzo)}</mark>` : esc(pezzo))).join("");
}

function tabellaSezione(s, q) {
    return `
    <div class="th-plan-section">
        <span class="th-section-tag">${esc(s.titolo)}</span>
        <table class="th-mini-table">
            ${s.colonne.length ? `<thead><tr>${s.colonne.map((c, i) => `<th class="${i ? "num" : ""}">${esc(c)}</th>`).join("")}</tr></thead>` : ""}
            <tbody>${s.righe.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? "num" : ""} ${/^-/.test(c) ? "neg" : ""}">${i ? esc(c) : evidenzia(c, q)}</td>`).join("")}</tr>`).join("")}</tbody>
        </table>
        ${s.note?.length ? `<ul class="th-plan-notes">${s.note.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}
    </div>`;
}

function renderPiano() {
    const confronta = tab === "confronta";
    const piano = confronta ? "Oro" : pianoDaTab(tab);
    const g = renderRail(gruppiGestori(piano));
    const main = $("planMain");
    if (!g) { main.innerHTML = `<div class="box"><p class="muted">Nessun risultato.</p></div>`; return; }
    localStorage.setItem("th:piani:gestore", g.chiave);
    const q = $("planSearch").value.trim().toLowerCase();
    const venditoriPiano = Object.entries(assegnazioni).filter(([, p]) => p === piano).map(([v]) => v);

    if (confronta) { main.innerHTML = renderConfronto(g); return; }

    main.innerHTML = g.pagine.map((p) => `
        <article class="box th-plan-card">
            <header>
                <div>
                    <span class="th-plan-badge plan-${piano.toLowerCase()}">Piano ${esc(piano)}</span>
                    <h2>${esc(p.gestore)}</h2>
                    <p>${esc(p.ambito)} · ${esc(p.segmento)}</p>
                </div>
                <button type="button" class="th-btn ghost" data-img="${esc(p.file)}">🖼 Pagina originale</button>
            </header>
            <div class="th-plan-sections">${p.sezioni.filter((s) => s.righe.length).map((s) => tabellaSezione(s, q)).join("")}</div>
            ${p.note?.length ? `<div class="th-plan-footnotes">${p.note.map((n) => `<p>${/STORNO|STORNI/i.test(n) ? "⏱ " : "• "}${esc(n)}</p>`).join("")}</div>` : ""}
        </article>`).join("") + (venditoriPiano.length ? `<p class="th-plan-who">Venditori su questo piano: ${venditoriPiano.map(esc).join(", ")}</p>` : "");
}

function renderConfronto(g) {
    const chiaveG = chiaveGestore(g.gestore);
    const righe = new Map();
    PIANI_TABELLARI.forEach((piano) => {
        (indice.piani[piano] || []).filter((p) => chiaveGestore(p.gestore) === chiaveG && p.segmento === g.segmento).forEach((p) => {
            p.sezioni.forEach((s) => s.righe.forEach((r) => r.forEach((c, i) => {
                if (!i || !/€/.test(c)) return;
                const k = `${s.titolo}|${r[0]}|${s.colonne[i] || ""}`;
                if (!righe.has(k)) righe.set(k, { sezione: s.titolo, voce: r[0], colonna: s.colonne[i] || "", valori: {} });
                righe.get(k).valori[piano] = c;
            })));
        });
    });
    const lista = [...righe.values()];
    return `
    <article class="box th-plan-card">
        <header><div><span class="th-plan-badge">Confronto</span><h2>${esc(g.gestore)}</h2><p>${esc(g.ambito)} · ${esc(g.segmento)}</p></div></header>
        <div class="table-wrapper"><table class="th-mini-table th-compare">
            <thead><tr><th>Sezione</th><th>Voce</th><th>Colonna</th>${PIANI_TABELLARI.map((p) => `<th class="num"><span class="th-plan-badge plan-${p.toLowerCase()}">${p}</span></th>`).join("")}<th class="num">Oro → Bronzo</th></tr></thead>
            <tbody>${lista.map((r) => {
                const o = importo(r.valori.Oro), b = importo(r.valori.Bronzo);
                const diff = Number.isFinite(o) && Number.isFinite(b) && o ? Math.round(((b - o) / Math.abs(o)) * 100) : null;
                return `<tr><td>${esc(r.sezione)}</td><td><strong>${esc(r.voce)}</strong></td><td class="muted">${esc(r.colonna)}</td>
                    ${PIANI_TABELLARI.map((p) => `<td class="num">${esc(r.valori[p] || "—")}</td>`).join("")}
                    <td class="num muted">${diff == null ? "" : `${diff > 0 ? "+" : ""}${diff}%`}</td></tr>`;
            }).join("")}</tbody>
        </table></div>
    </article>`;
}

// ---------- Assegnazioni ----------
function renderAssegnazioni() {
    const contratti = (() => { try { return JSON.parse(localStorage.getItem("contrattiTopHouse")) || []; } catch (e) { return []; } })();
    const conteggio = {};
    contratti.forEach((c) => { conteggio[c.venditore] = (conteggio[c.venditore] || 0) + 1; });
    const nomi = [...new Set([...venditori, ...Object.keys(assegnazioni), ...Object.keys(conteggio)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
    $("assignGrid").innerHTML = nomi.map((v) => {
        const p = assegnazioni[v] || "";
        return `<div class="th-assign-row">
            <div><strong>${esc(v)}</strong><small>${conteggio[v] || 0} contratti</small></div>
            <select data-vendor="${esc(v)}" class="th-select plan-select ${p ? `plan-${p.toLowerCase()}` : ""}">
                <option value="">— nessun piano —</option>
                ${TUTTI_I_PIANI.map((x) => `<option ${x === p ? "selected" : ""}>${x}</option>`).join("")}
            </select>
        </div>`;
    }).join("");
}

// ---------- Personalizzati ----------
function opzioniGestori() {
    const daPiani = indice ? [...new Set(Object.values(indice.piani).flat().map((p) => p.gestore))] : [];
    const daContratti = (() => { try { return (JSON.parse(localStorage.getItem("contrattiTopHouse")) || []).map((c) => c.gestore); } catch (e) { return []; } })();
    const perChiave = new Map();
    [...daContratti, ...daPiani].filter(Boolean).forEach((g) => { const k = chiaveGestore(g); if (!perChiave.has(k)) perChiave.set(k, g); });
    return [...perChiave.values()].sort((a, b) => a.localeCompare(b, "it"));
}

function renderPersonalizzati() {
    const sel = $("customVendor");
    const speciali = Object.entries(assegnazioni).filter(([, p]) => p === "Personalizzato" || p === "STD").map(([v]) => v).sort();
    const altri = venditori.filter((v) => !speciali.includes(v));
    const corrente = sel.value || localStorage.getItem("th:piani:custom") || speciali[0] || "";
    sel.innerHTML = `<optgroup label="Personalizzato / STD">${speciali.map((v) => `<option>${esc(v)}</option>`).join("")}</optgroup>
        <optgroup label="Altri venditori">${altri.map((v) => `<option>${esc(v)}</option>`).join("")}</optgroup>`;
    sel.value = corrente;
    // Valore ricordato non più in elenco: senza questo il menu restava vuoto e la tariffa si salvava senza venditore.
    if (!sel.value && sel.options.length) sel.selectedIndex = 0;
    const gs = $("customGestore");
    if (!gs.options.length) gs.innerHTML = `<option value="">Gestore…</option>` + opzioniGestori().map((g) => `<option>${esc(g)}</option>`).join("");
    const lista = tariffe.filter((t) => t.venditore === sel.value).sort((a, b) => `${a.gestore}${a.voce}`.localeCompare(`${b.gestore}${b.voce}`));
    const piano = assegnazioni[sel.value];
    $("customTable").innerHTML = `
        <thead><tr><th>Gestore</th><th>Voce</th><th class="num">Gettone</th><th></th></tr></thead>
        <tbody>${lista.length ? lista.map((t) => `<tr><td><strong>${esc(t.gestore)}</strong></td><td>${esc(t.voce || "Tutte")}</td><td class="num">${formatEuro(t.gettone)}</td>
            <td class="num"><button type="button" class="th-icon-btn danger" data-del="${esc(t.firestoreId)}" title="Elimina">🗑</button></td></tr>`).join("")
            : `<tr><td colspan="4" class="th-empty">Nessuna tariffa per ${esc(sel.value)}${piano ? ` (piano ${esc(piano)})` : ""}. Aggiungila qui sopra.</td></tr>`}</tbody>`;
}

// Importo scritto a mano: "12,50", "12.50" e "1.250,00" (come nel modulo dei contratti).
// importo() serve per le tabelle dei piani e toglie tutti i punti: "12.50" diventava 1250.
function importoInserito(valore) {
    let t = String(valore ?? "").replace(/[€\s]/g, "");
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    const n = Number.parseFloat(t);
    return Number.isFinite(n) ? n : NaN;
}

// ---------- Avvio ----------
async function avvia() {
    $("planTabs").addEventListener("click", (e) => {
        const a = e.target.closest("a[data-tab]");
        if (a) { e.preventDefault(); history.replaceState(null, "", `#${a.dataset.tab}`); mostra(); }
    });
    window.addEventListener("hashchange", mostra);
    $("planSearch").addEventListener("input", () => indice && renderPiano());
    $("planRail").addEventListener("click", (e) => {
        const b = e.target.closest("[data-g]");
        if (!b) return;
        gestoreSel = b.dataset.g;
        renderPiano();
        if (window.innerWidth < 900) $("planMain").scrollIntoView({ behavior: "smooth" });
    });
    $("planMain").addEventListener("click", async (e) => {
        const b = e.target.closest("[data-img]");
        if (!b) return;
        b.disabled = true;
        try {
            $("lightboxImg").src = await immaginePagina(b.dataset.img);
            $("lightbox").hidden = false;
        } catch (err) { UI().toast("Impossibile aprire la pagina originale.", "error"); }
        b.disabled = false;
    });
    $("lightbox").addEventListener("click", (e) => { if (e.target.id !== "lightboxImg") $("lightbox").hidden = true; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("lightbox").hidden = true; });

    $("assignGrid").addEventListener("change", async (e) => {
        const s = e.target.closest("select[data-vendor]");
        if (!s) return;
        const v = s.dataset.vendor;
        try {
            await salvaAssegnazione(v, s.value);
            assegnazioni[v] = s.value;
            s.className = `th-select plan-select ${s.value ? `plan-${s.value.toLowerCase()}` : ""}`;
            UI().toast(s.value ? `${v}: piano ${s.value}` : `${v}: nessun piano`);
        } catch (err) { console.error(err); UI().toast("Non sono riuscito a salvare il piano.", "error"); }
    });

    $("customVendor").addEventListener("change", () => { localStorage.setItem("th:piani:custom", $("customVendor").value); renderPersonalizzati(); });
    $("customForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const gettone = importoInserito($("customGettone").value);
        if (!$("customVendor").value) { UI().toast("Scegli il venditore a cui applicare la tariffa.", "error"); return; }
        if (!$("customGestore").value || !Number.isFinite(gettone)) { UI().toast("Indica gestore e gettone.", "error"); return; }
        try {
            const t = await salvaTariffaPersonalizzata({ venditore: $("customVendor").value, gestore: $("customGestore").value, voce: $("customVoce").value.trim(), gettone });
            tariffe.push(t);
            $("customVoce").value = ""; $("customGettone").value = "";
            renderPersonalizzati();
            UI().toast("Tariffa salvata");
        } catch (err) { console.error(err); UI().toast("Tariffa non salvata.", "error"); }
    });
    $("customTable").addEventListener("click", async (e) => {
        const b = e.target.closest("[data-del]");
        if (!b || !(await UI().conferma("Eliminare questa tariffa personalizzata?", { ok: "Elimina", pericolo: true }))) return;
        try {
            await eliminaTariffaPersonalizzata(b.dataset.del);
            tariffe = tariffe.filter((t) => t.firestoreId !== b.dataset.del);
            renderPersonalizzati();
        } catch (err) { console.error(err); UI().toast("Tariffa non eliminata: riprova.", "error"); }
    });

    $("unlockForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        $("unlockError").hidden = true;
        try {
            await impostaChiave($("unlockKey").value);
            $("unlockKey").value = "";
            $("unlockBox").hidden = true;
            await carica();
            UI().toast("Piani sbloccati");
        } catch (err) {
            console.error(err);
            $("unlockError").textContent = "Chiave non valida: controlla di averla copiata per intero.";
            $("unlockError").hidden = false;
        }
    });

    await carica();
}

async function carica() {
    try {
        indice = await caricaIndice();
        $("planVersion").textContent = `Rif. ${indice.versione} · gettoni già calcolati per il venditore`;
        $("unlockBox").hidden = true;
    } catch (e) {
        indice = null;
        $("unlockBox").hidden = e?.name !== "ChiaveMancante";
        if (e?.name !== "ChiaveMancante") UI().toast("Piani non disponibili: " + (e.message || e), "error", 5000);
    }
    try {
        const [a, t, nomi] = await Promise.all([leggiAssegnazioni(), leggiTariffePersonalizzate(), readVendorNames([])]);
        assegnazioni = a; tariffe = t; venditori = nomi.tutti;
    } catch (e) { console.warn(e); }
    venditori = [...new Set([...venditori, ...Object.keys(assegnazioni)])].sort((x, y) => x.localeCompare(y, "it"));
    mostra();
    // Conteggi contratti e gestori arrivano dai contratti: li aggiorno dal cloud (dopo "Esci" la copia locale è vuota).
    readCollection("contracts").then(() => {
        const gs = $("customGestore"), scelto = gs.value;
        gs.innerHTML = "";
        mostra();
        if (tab !== "personalizzati") return;
        gs.value = scelto;
    }).catch((e) => console.warn(e));
}

avvia();
