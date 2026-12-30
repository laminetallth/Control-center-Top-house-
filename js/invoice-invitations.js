// Inviti a fatturare — un solo script (sostituisce i 6 file che si sovrapponevano).
import { formatEuro } from "./formatters.js";
import { readCollection } from "./firebase-data.js";
import { readVendorNames, findVendor, canonicalVendorName, getVendors } from "./vendors-store.js";
import { normalizzaPartner } from "./partners-store.js";
import { db, doc, getDoc, setDoc, writeBatch, serverTimestamp } from "./firebase-config.js";

const AZIENDA = {
    ragioneSociale: "TOP HOUSE S.R.L.S.",
    indirizzo: "Viale Lombardia 30",
    citta: "21052 Busto Arsizio (VA)",
    partitaIva: "04154940128",
    sdi: "K0ROACV",
    email: "informazioni.th@gmail.com",
    sito: "www.tophouseitalia.com",
    logo: "assets/logo-tophouse-orizzontale.png"
};
const FISCO = { base: 0.67, inps: 0.2607, imposta: 0.05 };
const SEL_KEY = "th:invito:selezione";
const TIPI_VOCE = {
    bonus: { label: "Bonus", segno: 1, fattura: true },
    premio: { label: "Premio / gara", segno: 1, fattura: true },
    rimborso: { label: "Rimborso spese", segno: 1, fattura: true },
    rettifica: { label: "Rettifica", segno: 0, fattura: true },
    debito: { label: "Restituzione debito", segno: -1, fattura: true },
    anticipo: { label: "Anticipo già versato", segno: -1, fattura: true },
    trattenuta: { label: "Altra detrazione", segno: -1, fattura: true }
};

const $ = (id) => document.getElementById(id);
const UI = () => window.TopHouseUI || { toast: (m) => console.log(m), conferma: async (m) => window.confirm(m) };
const testo = (v) => String(v ?? "").trim();
const num = (v) => {
    if (typeof v === "number") return Number.isFinite(v) ? v : 0;
    let t = testo(v).replace(/[€\s]/g, "");
    if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
    const n = Number.parseFloat(t);
    return Number.isFinite(n) ? n : 0;
};
const esc = (v) => testo(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const dataIt = (iso) => { const m = testo(iso).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : "—"; };
const euroPdf = (n) => `${num(n).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const slug = (s) => testo(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

let contratti = [];
let venditori = [];
let logoDataUrl = "";
let logoRatio = 1200 / 227;
let datiVenditore = {};
let scelte = leggiScelte(); // firestoreId -> true/false (scelte manuali)
const vociCache = {};        // chiave invito -> [voci]

function leggiScelte() { try { return JSON.parse(localStorage.getItem(SEL_KEY)) || {}; } catch (e) { return {}; } }
function salvaScelte() { try { localStorage.setItem(SEL_KEY, JSON.stringify(scelte)); } catch (e) { /* ignore */ } }

function normalizza(c, i) {
    return {
        key: testo(c.firestoreId || c.id || i),
        id: testo(c.id),
        dataInserimento: testo(c.dataInserimento),
        dataEsito: testo(c.dataEsito),
        nome: testo(c.nome),
        cognome: testo(c.cognome),
        venditore: testo(c.venditore),
        partner: normalizzaPartner(c.partner),
        gestore: testo(c.gestore).toUpperCase() === "MAGIX" ? "MAGIS" : testo(c.gestore),
        servizio: testo(c.servizio),
        stato: testo(c.stato) || "Inserito",
        pagamentoVenditore: testo(c.pagamentoVenditore) || "Da pagare",
        gettoneVenditore: num(c.gettoneVenditore)
    };
}
const unita = (c) => (["luce+gas", "luce-gas", "lucegas"].includes(testo(c.servizio).toLowerCase().replace(/\s/g, "")) ? 2 : 1); // come nelle altre pagine
const importo = (c) => (c.stato === "Storno" ? -1 : 1) * c.gettoneVenditore;
const escluso = (c) => c.stato === "KO";
const predefinito = (c) => !escluso(c) && c.pagamentoVenditore === "Da pagare";
const incluso = (c) => !escluso(c) && (c.key in scelte ? scelte[c.key] : predefinito(c));

// ---------- Periodo ----------
function periodo() {
    let da = $("dateFromFilter").value, a = $("dateToFilter").value;
    const mese = $("monthFilter").value;
    if (mese && !da && !a) {
        const [y, m] = mese.split("-").map(Number);
        da = `${mese}-01`;
        a = `${mese}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
    }
    return { da, a, mese };
}
function etichettaPeriodo() {
    const { da, a, mese } = periodo();
    if (mese && da === `${mese}-01` && a.startsWith(mese)) { const [y, m] = mese.split("-"); return `${MESI[Number(m) - 1]} ${y}`; }
    if (da || a) return `${dataIt(da)} – ${dataIt(a)}`;
    return "Tutti i periodi";
}
function numeroDocumento() {
    const { da } = periodo();
    const ym = (da || new Date().toISOString()).slice(0, 7).replace("-", "");
    const iniziali = ($("vendorFilter").value.match(/\b\p{L}/gu) || []).join("").toUpperCase();
    return `IF-${ym}-${iniziali || "XX"}`;
}

function listaPeriodo() {
    const v = $("vendorFilter").value;
    if (!v) return [];
    const { da, a } = periodo();
    return contratti
        .filter((c) => c.venditore === v && (!da || c.dataInserimento >= da) && (!a || c.dataInserimento <= a))
        .sort((x, y) => x.dataInserimento.localeCompare(y.dataInserimento) || x.cognome.localeCompare(y.cognome));
}
const selezionati = () => listaPeriodo().filter(incluso);

function calcoloFiscale(lordo) {
    const base = lordo * FISCO.base;
    const inps = base * FISCO.inps;
    const imposta = (base - inps) * FISCO.imposta;
    return { lordo, base, inps, imposta, netto: lordo - inps - imposta };
}

// ---------- Bonus, rimborsi e trattenute ----------
function chiaveInvito() {
    const v = $("vendorFilter").value;
    if (!v) return "";
    const { da, a } = periodo();
    return `${slug(v)}__${da || "inizio"}__${a || "fine"}`;
}
const voci = () => vociCache[chiaveInvito()] || [];
function valoreVoce(x) {
    const t = TIPI_VOCE[x.tipo] || TIPI_VOCE.rettifica;
    return t.segno === 0 ? num(x.importo) : t.segno * Math.abs(num(x.importo));
}
function totali(lista) {
    const compensi = lista.reduce((t, c) => t + importo(c), 0);
    const vv = voci();
    const inFattura = vv.filter((x) => (TIPI_VOCE[x.tipo] || {}).fattura !== false).reduce((t, x) => t + valoreVoce(x), 0);
    const trattenute = -vv.filter((x) => (TIPI_VOCE[x.tipo] || {}).fattura === false).reduce((t, x) => t + valoreVoce(x), 0);
    const inPiu = vv.filter((x) => valoreVoce(x) > 0).reduce((t, x) => t + valoreVoce(x), 0);
    const inMeno = -vv.filter((x) => valoreVoce(x) < 0).reduce((t, x) => t + valoreVoce(x), 0);
    const daFatturare = compensi + inFattura;
    const f = calcoloFiscale(daFatturare);
    return { compensi, inFattura, inPiu, inMeno, trattenute, daFatturare, f, daPagare: daFatturare - trattenute, nettoPagare: f.netto - trattenute, voci: vv };
}
const vociInCarico = {};      // chiave invito -> caricamento in corso
// Finché le voci salvate non sono arrivate non considero l'invito "vuoto":
// aggiungendo una voce in quel momento si sovrascrivevano quelle già presenti.
function caricaVoci() {
    const k = chiaveInvito();
    if (!k || vociCache[k]) return Promise.resolve();
    if (vociInCarico[k]) return vociInCarico[k];
    vociInCarico[k] = (async () => {
        try {
            const s = await getDoc(doc(db, "invitiVoci", k));
            vociCache[k] = s.exists() ? (s.data().voci || []) : [];
        } catch (e) { console.warn(e); }
        delete vociInCarico[k];
        render();
    })();
    return vociInCarico[k];
}
async function salvaVoci() {
    const k = chiaveInvito();
    const { da, a } = periodo();
    await setDoc(doc(db, "invitiVoci", k), { venditore: $("vendorFilter").value, da, a, voci: vociCache[k] || [], updatedAt: serverTimestamp() });
}
function renderVoci() {
    const body = $("extraBody");
    const v = $("vendorFilter").value;
    $("extraForm").classList.toggle("disabled", !v);
    const vv = voci();
    body.innerHTML = vv.length ? vv.map((x) => {
        const t = TIPI_VOCE[x.tipo] || TIPI_VOCE.rettifica;
        const val = valoreVoce(x);
        return `<tr><td><span class="th-pill ${val >= 0 ? "tone-positive" : "tone-negative"}">${esc(t.label)}</span></td>
            <td>${esc(x.descrizione) || "<span class='muted'>—</span>"}<small>${val >= 0 ? "si aggiunge all'invito" : "si toglie dall'invito"}</small></td>
            <td class="num ${val < 0 ? "neg" : ""}">${val > 0 ? "+" : ""}${formatEuro(val)}</td>
            <td class="num"><button type="button" class="th-icon-btn danger" data-del-voce="${esc(x.id)}" title="Elimina">🗑</button></td></tr>`;
    }).join("") : `<tr><td colspan="4" class="th-empty">${v ? "Nessun bonus o trattenuta per questo invito." : "Scegli un venditore."}</td></tr>`;
}

// ---------- Render ----------
function tono(stato) {
    if (stato === "OK" || stato === "Pagato") return "positive";
    if (stato === "KO" || stato === "Storno") return "negative";
    return "warning";
}
function render() {
    const lista = listaPeriodo();
    const scelti = lista.filter(incluso);
    const T = totali(scelti);
    const lordo = T.compensi;
    const f = T.f;
    const v = $("vendorFilter").value;

    $("selectedVendorLabel").textContent = v || "—";
    $("selectedPeriodLabel").textContent = v ? etichettaPeriodo() : "Scegli un venditore";
    $("totalContracts").textContent = scelti.reduce((t, c) => t + unita(c), 0);
    $("totalContractsSub").textContent = lista.length ? `${scelti.length} righe su ${lista.length} nel periodo` : " ";
    $("totalAmount").textContent = formatEuro(T.daFatturare);
    $("totalAmountSub").textContent = v ? `${numeroDocumento()}${T.inFattura ? ` · voci extra ${T.inFattura > 0 ? "+" : ""}${formatEuro(T.inFattura)}` : ""}` : " ";
    $("payAmount").textContent = formatEuro(T.daPagare);
    $("payAmountSub").textContent = `Netto stimato ${formatEuro(T.nettoPagare)}${T.trattenute ? ` · trattenute ${formatEuro(T.trattenute)}` : ""}`;

    const body = $("invoicePreviewBody");
    if (!v) body.innerHTML = `<tr><td colspan="9" class="th-empty">Scegli un venditore per vedere i suoi contratti.</td></tr>`;
    else if (!lista.length) body.innerHTML = `<tr><td colspan="9" class="th-empty">Nessun contratto di ${esc(v)} nel periodo scelto.</td></tr>`;
    else body.innerHTML = lista.map((c) => {
        const ok = incluso(c);
        return `<tr data-key="${esc(c.key)}" class="${ok ? "row-selected" : ""} ${escluso(c) ? "row-ko" : ""}">
            <td class="col-check"><input type="checkbox" ${ok ? "checked" : ""} ${escluso(c) ? "disabled title='KO: non si fattura'" : ""} aria-label="Includi ${esc(c.cognome)}"></td>
            <td><strong>${esc(c.cognome)}</strong> ${esc(c.nome)}</td>
            <td class="nowrap">${dataIt(c.dataInserimento)}</td>
            <td>${esc(c.partner)}</td>
            <td>${esc(c.gestore)}</td>
            <td>${esc(c.servizio)}</td>
            <td><span class="th-pill tone-${tono(c.stato)}">${esc(c.stato)}</span></td>
            <td><span class="th-pill ${c.pagamentoVenditore === "Pagato" ? "tone-positive" : c.pagamentoVenditore === "Da pagare" ? "tone-warning" : ""}">${esc(c.pagamentoVenditore)}</span></td>
            <td class="num ${importo(c) < 0 ? "neg" : ""}">${escluso(c) ? "<span class='muted'>—</span>" : formatEuro(importo(c))}</td>
        </tr>`;
    }).join("");
    $("invoicePreviewFoot").innerHTML = lista.length ? `<tr><td></td><td colspan="7"><strong>Totale selezionati</strong></td><td class="num">${formatEuro(lordo)}</td></tr>` : "";

    $("taxBox").innerHTML = `
        <h4>Calcolo stimato</h4>
        <dl>
            <dt>Compensi contratti</dt><dd>${formatEuro(T.compensi)}</dd>
            ${T.inPiu ? `<dt>Bonus e rimborsi</dt><dd>+${formatEuro(T.inPiu)}</dd>` : ""}
            ${T.inMeno ? `<dt>Anticipi e debiti</dt><dd>−${formatEuro(T.inMeno)}</dd>` : ""}
            <dt><strong>Da fatturare</strong></dt><dd>${formatEuro(T.daFatturare)}</dd>
            <dt>INPS 26,07% su base 67%</dt><dd>−${formatEuro(f.inps)}</dd>
            <dt>Imposta 5%</dt><dd>−${formatEuro(f.imposta)}</dd>
            ${T.trattenute ? `<dt>Trattenute</dt><dd>−${formatEuro(T.trattenute)}</dd>` : ""}
            <dt class="tot">Netto stimato da ricevere</dt><dd class="tot">${formatEuro(T.nettoPagare)}</dd>
        </dl>`;
    renderVoci();
    renderDatiVenditore();
}

function renderDatiVenditore() {
    const v = $("vendorFilter").value;
    $("vendorDataForm").classList.toggle("disabled", !v);
    const d = datiVenditore[v] || {};
    if ($("vendorDataForm").dataset.for === v) return;
    $("vendorDataForm").dataset.for = v;
    $("vdNome").value = d.ragioneSociale || v;
    $("vdCf").value = d.codiceFiscale || "";
    $("vdPiva").value = d.partitaIva || "";
    $("vdIndirizzo").value = d.indirizzo || "";
    $("vdIban").value = d.iban || "";
}

// Documento del profilo: quello dell'anagrafica condivisa (lo stesso della pagina Venditori).
function idProfili(v) {
    const p = findVendor(v, getVendors());
    return [...new Set([p?.firestoreId, ...(p?.docIds || []), slug(v)].filter(Boolean))];
}

async function caricaDatiVenditore(v) {
    if (!v || datiVenditore[v]) return;
    try {
        let dati = {};
        for (const id of idProfili(v)) {
            const s = await getDoc(doc(db, "vendorProfiles", id));
            if (s.exists() && s.data().fatturazione) { dati = s.data().fatturazione; break; }
        }
        datiVenditore[v] = dati;
    } catch (e) { datiVenditore[v] = {}; }
    $("vendorDataForm").dataset.for = "";
    render();
}

// ---------- Export ----------
async function caricaLogo() {
    try {
        const blob = await (await fetch(AZIENDA.logo)).blob();
        logoDataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
        const img = new Image();
        await new Promise((r) => { img.onload = r; img.onerror = r; img.src = logoDataUrl; });
        if (img.width) logoRatio = img.width / img.height;
    } catch (e) { logoDataUrl = ""; }
}

function pronto() {
    if (!$("vendorFilter").value) { UI().toast("Scegli prima un venditore.", "info"); return null; }
    const s = selezionati();
    if (!s.length && !voci().length) { UI().toast("Seleziona almeno un contratto o aggiungi un bonus.", "info"); return null; }
    return s;
}
function nomeFile(ext) {
    const v = $("vendorFilter").value.replace(/[^a-z0-9]+/gi, "_");
    return `Invito_a_fatturare_${v}_${etichettaPeriodo().replace(/[^a-z0-9]+/gi, "_")}.${ext}`;
}
function datiCollaboratore() {
    const v = $("vendorFilter").value;
    const d = datiVenditore[v] || {};
    return { nome: d.ragioneSociale || v, cf: d.codiceFiscale, piva: d.partitaIva, indirizzo: d.indirizzo, iban: d.iban };
}

function esportaPdf() {
    const lista = pronto();
    if (!lista) return;
    if (!window.jspdf?.jsPDF) { UI().toast("Libreria PDF non caricata: ricarica la pagina.", "error"); return; }
    const { jsPDF } = window.jspdf;
    const pdf = new jsPDF({ unit: "mm", format: "a4" });
    const W = 210, M = 16;
    const DARK = [11, 18, 32], GRAY = [100, 116, 139], ORANGE = [255, 123, 0], RED = [217, 4, 41], SOFT = [250, 248, 245], LINE = [231, 229, 228];
    const T = totali(lista);
    const lordo = T.daFatturare;
    const f = T.f;
    const netto = $("modeFilter").value === "net";
    const col = datiCollaboratore();
    const nDoc = numeroDocumento();
    const oggi = new Date().toLocaleDateString("it-IT");
    const per = etichettaPeriodo();

    const gradiente = (x, y, w, h) => {
        const passi = 60;
        for (let i = 0; i < passi; i += 1) {
            const t = i / (passi - 1);
            pdf.setFillColor(Math.round(RED[0] + (ORANGE[0] - RED[0]) * t), Math.round(RED[1] + (ORANGE[1] - RED[1]) * t), Math.round(RED[2] + (ORANGE[2] - RED[2]) * t));
            pdf.rect(x + (w / passi) * i, y, w / passi + 0.15, h, "F");
        }
    };
    const etichetta = (t, x, y) => { pdf.setFont("helvetica", "bold"); pdf.setFontSize(7); pdf.setTextColor(...ORANGE); pdf.text(t.toUpperCase(), x, y, { charSpace: 0.4 }); };

    // Intestazione
    if (logoDataUrl) pdf.addImage(logoDataUrl, "PNG", M, 13, 62, 62 / logoRatio, "logo", "FAST");
    else { pdf.setFont("helvetica", "bold"); pdf.setFontSize(18); pdf.setTextColor(...DARK); pdf.text("TOP HOUSE", M, 22); }
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(17); pdf.setTextColor(...DARK);
    pdf.text("INVITO A FATTURARE", W - M, 19, { align: "right" });
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(8.5); pdf.setTextColor(...GRAY);
    pdf.text(`N. ${nDoc}   ·   Emesso il ${oggi}`, W - M, 25, { align: "right" });
    gradiente(M, 32, W - 2 * M, 1.1);

    // Committente / collaboratore
    const yB = 38, hB = 34, wB = (W - 2 * M - 6) / 2;
    [[M, "Committente", [AZIENDA.ragioneSociale, AZIENDA.indirizzo, AZIENDA.citta, `P.IVA ${AZIENDA.partitaIva}`, `Codice SDI ${AZIENDA.sdi}`, AZIENDA.email]],
     [M + wB + 6, "Collaboratore", [col.nome, col.indirizzo, col.cf ? `C.F. ${col.cf}` : "", col.piva ? `P.IVA ${col.piva}` : "", col.iban ? `IBAN ${col.iban}` : ""].filter(Boolean)]]
        .forEach(([x, titolo, righe]) => {
            pdf.setFillColor(...SOFT); pdf.setDrawColor(...LINE); pdf.roundedRect(x, yB, wB, hB, 2.5, 2.5, "FD");
            etichetta(titolo, x + 5, yB + 6.5);
            righe.forEach((r, i) => {
                pdf.setFont("helvetica", i === 0 ? "bold" : "normal"); pdf.setFontSize(i === 0 ? 10 : 8.5); pdf.setTextColor(...(i === 0 ? DARK : [51, 65, 85]));
                pdf.text(String(r), x + 5, yB + 12.5 + i * 4.3, { maxWidth: wB - 10 });
            });
        });

    // Riepilogo
    const yR = yB + hB + 6, wR = (W - 2 * M) / 3;
    pdf.setDrawColor(...LINE); pdf.roundedRect(M, yR, W - 2 * M, 18, 2.5, 2.5, "S");
    [["Periodo di competenza", per], ["Contratti inclusi", `${lista.reduce((t, c) => t + unita(c), 0)}`], ["Totale da fatturare", euroPdf(lordo)]].forEach(([t, v], i) => {
        const x = M + wR * i + 5;
        if (i) { pdf.setDrawColor(...LINE); pdf.line(M + wR * i, yR + 3, M + wR * i, yR + 15); }
        etichetta(t, x, yR + 6.5);
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(i === 2 ? 13 : 11); pdf.setTextColor(...(i === 2 ? RED : DARK));
        pdf.text(v, x, yR + 13.5);
    });

    // Tabella
    pdf.autoTable({
        startY: yR + 25,
        margin: { left: M, right: M, bottom: 24 },
        head: [["#", "Cliente", "Inserimento", "Gestore", "Servizio", "Stato", "Importo"]],
        body: lista.map((c, i) => [i + 1, `${c.cognome} ${c.nome}`.trim(), dataIt(c.dataInserimento), c.gestore, c.servizio, c.stato, euroPdf(importo(c))]),
        theme: "plain",
        styles: { font: "helvetica", fontSize: 8.5, cellPadding: { top: 2.6, bottom: 2.6, left: 2.5, right: 2.5 }, textColor: [30, 41, 59], lineColor: LINE, lineWidth: { bottom: 0.2 } },
        headStyles: { fillColor: DARK, textColor: 255, fontStyle: "bold", fontSize: 8, lineWidth: 0 },
        alternateRowStyles: { fillColor: SOFT },
        columnStyles: { 0: { cellWidth: 9, textColor: GRAY }, 2: { cellWidth: 24 }, 5: { cellWidth: 20 }, 6: { halign: "right", cellWidth: 26, fontStyle: "bold" } },
        didParseCell: (d) => {
            if (d.section === "head" && d.column.index === 6) d.cell.styles.halign = "right";
            if (d.section === "body" && lista[d.row.index]?.stato === "Storno") d.cell.styles.textColor = RED;
        }
    });

    // Bonus, rimborsi e trattenute
    let yV = pdf.lastAutoTable.finalY;
    if (T.voci.length) {
        pdf.autoTable({
            startY: yV + 6,
            margin: { left: M, right: M, bottom: 24 },
            head: [["Voce", "Descrizione", "", "Importo"]],
            body: T.voci.map((x) => {
                const t = TIPI_VOCE[x.tipo] || TIPI_VOCE.rettifica;
                const val = valoreVoce(x);
                return [t.label, x.descrizione || "", val >= 0 ? "Aggiunta" : "Detrazione", `${val > 0 ? "+ " : val < 0 ? "- " : ""}${euroPdf(Math.abs(val))}`];
            }),
            theme: "plain",
            styles: { font: "helvetica", fontSize: 8.5, cellPadding: { top: 2.4, bottom: 2.4, left: 2.5, right: 2.5 }, textColor: [30, 41, 59], lineColor: LINE, lineWidth: { bottom: 0.2 } },
            headStyles: { fillColor: [255, 244, 230], textColor: DARK, fontStyle: "bold", fontSize: 8, lineWidth: 0 },
            columnStyles: { 0: { cellWidth: 42, fontStyle: "bold" }, 2: { cellWidth: 38, textColor: GRAY }, 3: { halign: "right", cellWidth: 26, fontStyle: "bold" } },
            didParseCell: (d) => {
                if (d.section === "head" && d.column.index === 3) d.cell.styles.halign = "right";
                if (d.section === "body" && valoreVoce(T.voci[d.row.index]) < 0 && d.column.index === 3) d.cell.styles.textColor = RED;
            }
        });
        yV = pdf.lastAutoTable.finalY;
    }

    // Totali + istruzioni
    let y = yV + 7;
    const wT = 78, xT = W - M - wT;
    const righe = [["Compensi contratti", euroPdf(T.compensi)]];
    if (T.inPiu) righe.push(["Bonus e rimborsi", `+ ${euroPdf(T.inPiu)}`]);
    if (T.inMeno) righe.push(["Anticipi, debiti e detrazioni", `- ${euroPdf(T.inMeno)}`]);
    if (netto) righe.push(["INPS gestione separata (26,07% su 67%)", `- ${euroPdf(f.inps)}`], ["Imposta sostitutiva (5%)", `- ${euroPdf(f.imposta)}`], ["Netto stimato", euroPdf(f.netto)]);
    const altezza = righe.length * 6 + 18 + (T.trattenute ? 20 : 0);
    if (y + altezza > 297 - 26) { pdf.addPage(); y = 20; }
    righe.forEach(([t, v], i) => {
        const yy = y + 4 + i * 6;
        pdf.setFont("helvetica", righe[i][0] === "Netto stimato" ? "bold" : "normal"); pdf.setFontSize(8.5); pdf.setTextColor(51, 65, 85);
        pdf.text(t, xT, yy); pdf.text(v, W - M, yy, { align: "right" });
    });
    const yTot = y + 4 + righe.length * 6;
    gradiente(xT, yTot, wT, 11);
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(9); pdf.setTextColor(255, 255, 255);
    pdf.text("TOTALE DA FATTURARE", xT + 4, yTot + 7.1);
    pdf.setFontSize(12); pdf.text(euroPdf(lordo), W - M - 4, yTot + 7.3, { align: "right" });
    let yFine = yTot + 11;
    if (T.trattenute) {
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(8.5); pdf.setTextColor(51, 65, 85);
        pdf.text("Trattenute sul pagamento", xT, yFine + 5.5);
        pdf.setTextColor(...RED); pdf.text(`- ${euroPdf(T.trattenute)}`, W - M, yFine + 5.5, { align: "right" });
        pdf.setFillColor(...DARK); pdf.roundedRect(xT, yFine + 8.5, wT, 10, 1.5, 1.5, "F");
        pdf.setFont("helvetica", "bold"); pdf.setFontSize(8.5); pdf.setTextColor(255, 255, 255);
        pdf.text(netto ? "DA RICEVERE (NETTO STIMATO)" : "IMPORTO CHE VERRÀ PAGATO", xT + 4, yFine + 14.8);
        pdf.setFontSize(11); pdf.text(euroPdf(netto ? T.nettoPagare : T.daPagare), W - M - 4, yFine + 15, { align: "right" });
        yFine += 19;
    }

    const wI = W - 2 * M - wT - 8;
    etichetta("Istruzioni per la fattura", M, y + 4);
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(8.2); pdf.setTextColor(51, 65, 85);
    const istruzioni = [
        `Intestare a ${AZIENDA.ragioneSociale}, ${AZIENDA.indirizzo}, ${AZIENDA.citta}`,
        `P.IVA ${AZIENDA.partitaIva} · Codice destinatario SDI ${AZIENDA.sdi}`,
        `Causale: compensi per attività di procacciamento d'affari – ${per}`,
        `Indicare il riferimento ${nDoc} e il proprio IBAN per il pagamento.`
    ];
    if (T.trattenute) istruzioni.push(`Le trattenute (${euroPdf(T.trattenute)}) non vanno indicate in fattura: vengono scalate al momento del pagamento.`);
    let yi = y + 9.5;
    istruzioni.forEach((r) => { const l = pdf.splitTextToSize(r, wI); pdf.text(l, M, yi); yi += l.length * 3.9 + 1.2; });
    if (netto) {
        pdf.setFontSize(7); pdf.setTextColor(...GRAY);
        pdf.text(pdf.splitTextToSize("Il netto è una stima su base imponibile 67%, INPS 26,07% e imposta 5%: non sostituisce il calcolo del proprio commercialista.", wI), M, yi + 1);
    }

    // Firma
    const yF = Math.max(yFine + 15, yi + 16);
    if (yF < 297 - 26) {
        pdf.setDrawColor(...LINE); pdf.line(W - M - 62, yF, W - M, yF);
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(8); pdf.setTextColor(...GRAY);
        pdf.text(`Per ${AZIENDA.ragioneSociale}`, W - M - 31, yF + 4.5, { align: "center" });
    }

    // Piè di pagina su ogni pagina
    const pagine = pdf.getNumberOfPages();
    for (let p = 1; p <= pagine; p += 1) {
        pdf.setPage(p);
        pdf.setDrawColor(...LINE); pdf.line(M, 284, W - M, 284);
        pdf.setFont("helvetica", "normal"); pdf.setFontSize(7); pdf.setTextColor(...GRAY);
        pdf.text(`${AZIENDA.ragioneSociale} · ${AZIENDA.indirizzo}, ${AZIENDA.citta} · P.IVA ${AZIENDA.partitaIva} · ${AZIENDA.sito}`, M, 289);
        pdf.text(`${nDoc} · Pagina ${p} di ${pagine}`, W - M, 289, { align: "right" });
    }
    pdf.save(nomeFile("pdf"));
    UI().toast("PDF pronto");
}

function esportaExcel() {
    const lista = pronto();
    if (!lista) return;
    if (!window.XLSX) { UI().toast("Libreria Excel non caricata: ricarica la pagina.", "error"); return; }
    const T = totali(lista);
    const lordo = T.daFatturare;
    const f = T.f;
    const col = datiCollaboratore();
    const righe = [
        ["INVITO A FATTURARE", "", "", "", "", "", numeroDocumento()],
        [`${AZIENDA.ragioneSociale} · ${AZIENDA.indirizzo}, ${AZIENDA.citta} · P.IVA ${AZIENDA.partitaIva} · SDI ${AZIENDA.sdi}`],
        [`Collaboratore: ${col.nome}${col.cf ? ` · C.F. ${col.cf}` : ""}${col.piva ? ` · P.IVA ${col.piva}` : ""}`],
        [`Periodo: ${etichettaPeriodo()}`],
        [],
        ["#", "Cliente", "Inserimento", "Gestore", "Servizio", "Stato", "Importo €"],
        ...lista.map((c, i) => [i + 1, `${c.cognome} ${c.nome}`.trim(), dataIt(c.dataInserimento), c.gestore, c.servizio, c.stato, Math.round(importo(c) * 100) / 100]),
        [],
        ["", "", "", "", "", "Compensi contratti", Math.round(T.compensi * 100) / 100],
        ...T.voci.map((x) => ["", (TIPI_VOCE[x.tipo] || TIPI_VOCE.rettifica).label, x.descrizione || "", "", "", valoreVoce(x) < 0 ? "Detrazione" : "Aggiunta", Math.round(valoreVoce(x) * 100) / 100]),
        ["", "", "", "", "", "Totale da fatturare", Math.round(lordo * 100) / 100]
    ];
    if (T.trattenute) righe.push(["", "", "", "", "", "Importo da pagare", Math.round(T.daPagare * 100) / 100]);
    if ($("modeFilter").value === "net") {
        righe.push(["", "", "", "", "", "INPS 26,07% (stima)", -Math.round(f.inps * 100) / 100]);
        righe.push(["", "", "", "", "", "Imposta 5% (stima)", -Math.round(f.imposta * 100) / 100]);
        righe.push(["", "", "", "", "", "Netto stimato da ricevere", Math.round(T.nettoPagare * 100) / 100]);
    }
    const ws = window.XLSX.utils.aoa_to_sheet(righe);
    ws["!cols"] = [{ wch: 5 }, { wch: 32 }, { wch: 13 }, { wch: 16 }, { wch: 14 }, { wch: 22 }, { wch: 16 }];
    const wb = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(wb, ws, "Invito a fatturare");
    window.XLSX.writeFile(wb, nomeFile("xlsx"));
}

async function segnaPagati() {
    const lista = selezionati();
    if (!lista.length) { UI().toast("Seleziona prima i contratti pagati.", "info"); return; }
    const tot = lista.reduce((t, c) => t + importo(c), 0);
    if (!(await UI().conferma(`Segnare ${lista.length} contratti di ${$("vendorFilter").value} come “Pagato” (${formatEuro(tot)})?`, { titolo: "Pagamento venditore", ok: "Segna come pagati" }))) return;
    try {
        const batch = writeBatch(db);
        lista.forEach((c) => batch.set(doc(db, "contracts", c.key), { pagamentoVenditore: "Pagato", updatedAt: serverTimestamp() }, { merge: true }));
        await batch.commit();
        lista.forEach((c) => { c.pagamentoVenditore = "Pagato"; delete scelte[c.key]; });
        salvaScelte();
        // aggiorna anche la copia locale usata dalle altre pagine
        try {
            const cache = JSON.parse(localStorage.getItem("contrattiTopHouse")) || [];
            const chiavi = new Set(lista.map((c) => c.key));
            localStorage.setItem("contrattiTopHouse", JSON.stringify(cache.map((x) => chiavi.has(testo(x.firestoreId || x.id)) ? { ...x, pagamentoVenditore: "Pagato" } : x)));
        } catch (e) { /* ignore */ }
        // Dopo il pagamento restano visibili ma non più selezionati (un contratto "Pagato" non lo è di suo).
        // Non salvo un "escluso" fisso: se il pagamento torna "Da pagare" deve rientrare nel prossimo invito.
        render();
        UI().toast(`${lista.length} contratti segnati come pagati`);
    } catch (e) {
        console.error(e);
        UI().toast("Non sono riuscito a salvare: riprova.", "error");
    }
}

// ---------- Avvio ----------
function popolaVenditori() {
    const sel = $("vendorFilter");
    const corrente = sel.value;
    const nomi = [...new Set([...venditori, ...contratti.map((c) => c.venditore)].filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));
    sel.innerHTML = `<option value="">Seleziona venditore</option>` + nomi.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
    if (corrente) sel.value = corrente;
}

function collega() {
    $("vendorFilter").addEventListener("change", () => { caricaDatiVenditore($("vendorFilter").value); caricaVoci(); render(); });
    ["monthFilter", "dateFromFilter", "dateToFilter"].forEach((id) => $(id).addEventListener("change", () => setTimeout(caricaVoci, 0)));
    $("extraForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const k = chiaveInvito();
        if (!k) { UI().toast("Scegli prima un venditore.", "info"); return; }
        const tipo = $("extraTipo").value;
        const valore = num($("extraImporto").value);
        if (!valore) { UI().toast("Indica l'importo.", "error"); $("extraImporto").focus(); return; }
        await caricaVoci();
        if (k !== chiaveInvito() || !vociCache[k]) { UI().toast("Voci dell'invito non ancora caricate: riprova tra un attimo.", "error"); return; }
        const voce = { id: `v${Date.now()}`, tipo, descrizione: $("extraDescrizione").value.trim(), importo: tipo === "rettifica" ? valore : Math.abs(valore) };
        vociCache[k] = [...voci(), voce];
        render();
        try { await salvaVoci(); $("extraDescrizione").value = ""; $("extraImporto").value = ""; UI().toast(`${TIPI_VOCE[tipo].label} aggiunto`); }
        catch (err) { console.error(err); vociCache[k] = voci().filter((x) => x.id !== voce.id); render(); UI().toast("Voce non salvata.", "error"); }
    });
    $("extraBody").addEventListener("click", async (e) => {
        const b = e.target.closest("[data-del-voce]");
        if (!b || !(await UI().conferma("Eliminare questa voce dall'invito?", { ok: "Elimina", pericolo: true }))) return;
        const k = chiaveInvito();
        if (!vociCache[k]) return;
        const prima = voci();
        vociCache[k] = prima.filter((x) => x.id !== b.dataset.delVoce);
        render();
        try { await salvaVoci(); } catch (err) { vociCache[k] = prima; render(); UI().toast("Non eliminata: riprova.", "error"); }
    });
    $("monthFilter").addEventListener("change", () => {
        if ($("monthFilter").value) { $("dateFromFilter").value = ""; $("dateToFilter").value = ""; ["dateFromFilter", "dateToFilter"].forEach((id) => $(id).dispatchEvent(new Event("input"))); }
        render();
    });
    ["dateFromFilter", "dateToFilter"].forEach((id) => $(id).addEventListener("change", () => {
        if ($(id).value && $("monthFilter").value) { $("monthFilter").value = ""; $("monthFilter").dispatchEvent(new Event("input")); }
        render();
    }));
    $("modeFilter").addEventListener("change", render);
    $("resetFilters").addEventListener("click", () => {
        ["vendorFilter", "monthFilter", "dateFromFilter", "dateToFilter"].forEach((id) => { $(id).value = ""; });
        $("modeFilter").value = "gross";
        render();
    });
    $("invoicePreviewBody").addEventListener("change", (e) => {
        const chk = e.target.closest("input[type=checkbox]");
        if (!chk) return;
        const key = chk.closest("tr").dataset.key;
        const c = contratti.find((x) => x.key === key);
        if (c && chk.checked === predefinito(c)) delete scelte[key]; else scelte[key] = chk.checked;
        salvaScelte();
        render();
    });
    $("selectAll").addEventListener("click", () => { listaPeriodo().filter((c) => !escluso(c)).forEach((c) => { scelte[c.key] = true; }); salvaScelte(); render(); });
    $("selectNone").addEventListener("click", () => { listaPeriodo().forEach((c) => { scelte[c.key] = false; }); salvaScelte(); render(); });
    $("markPaid").addEventListener("click", segnaPagati);
    $("exportPdf").addEventListener("click", esportaPdf);
    $("exportExcel").addEventListener("click", esportaExcel);
    $("vendorDataForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const v = $("vendorFilter").value;
        if (!v) { UI().toast("Scegli prima un venditore.", "info"); return; }
        const dati = { ragioneSociale: $("vdNome").value.trim(), codiceFiscale: $("vdCf").value.trim().toUpperCase(), partitaIva: $("vdPiva").value.trim(), indirizzo: $("vdIndirizzo").value.trim(), iban: $("vdIban").value.replace(/\s/g, "").toUpperCase() };
        try {
            // Salvo solo i dati di fatturazione: scrivendo anche il nome si rinominava il profilo
            // (o se ne creava uno "fantasma" per un venditore presente solo nei contratti).
            await setDoc(doc(db, "vendorProfiles", idProfili(v)[0]), { fatturazione: dati, updatedAt: serverTimestamp() }, { merge: true });
            datiVenditore[v] = dati;
            UI().toast(`Dati di ${v} salvati`);
        } catch (err) { console.error(err); UI().toast("Dati non salvati.", "error"); }
    });
}

async function avvia() {
    try { contratti = (JSON.parse(localStorage.getItem("contrattiTopHouse")) || []).map(normalizza); } catch (e) { contratti = []; }
    collega();
    popolaVenditori();
    render();
    caricaLogo();
    const stato = $("firebaseStatus");
    try {
        const [dati, nomi] = await Promise.all([readCollection("contracts"), readVendorNames([]).catch(() => ({ tutti: [] }))]);
        venditori = nomi.tutti || [];
        // Stesso venditore scritto con maiuscole o spazi diversi nei contratti: un solo nome nel menu.
        contratti = dati.map(normalizza).map((c) => ({ ...c, venditore: canonicalVendorName(c.venditore, getVendors()) }));
        popolaVenditori();
        stato.textContent = `Online · ${contratti.length} contratti`;
        stato.className = "firebase-status online";
    } catch (e) {
        console.error(e);
        stato.textContent = "Firebase non raggiungibile: dati dall'ultima copia salvata";
        stato.className = "firebase-status error";
    }
    caricaDatiVenditore($("vendorFilter").value);
    caricaVoci();
    render();
}

avvia();
