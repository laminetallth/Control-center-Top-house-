// Piani compensi TOP HOUSE: dati cifrati nel sito (il repository è pubblico),
// la chiave per leggerli è salvata su Firebase e la legge solo chi ha fatto l'accesso.
import { db, doc, getDoc, setDoc, collection, getDocs, deleteDoc, serverTimestamp } from "./firebase-config.js";

const CARTELLA = "data/piani/";
const DOC_CHIAVE = () => doc(db, "impostazioni", "pianiCompensi");
const DOC_ASSEGNAZIONI = () => doc(db, "impostazioni", "pianiAssegnazioni");
export const PIANI_TABELLARI = ["Oro", "Argento", "Bronzo"];
export const TUTTI_I_PIANI = ["Oro", "Argento", "Bronzo", "STD", "Personalizzato"];

let chiavePromise = null;
let indicePromise = null;
const immaginiCache = new Map();

function b64ToBytes(b64) {
    const bin = atob(String(b64).trim());
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
}

async function importaChiave(b64) {
    return crypto.subtle.importKey("raw", b64ToBytes(b64), { name: "AES-GCM" }, false, ["decrypt"]);
}

async function decifra(buffer, chiave) {
    const dati = new Uint8Array(buffer);
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: dati.slice(0, 12) }, chiave, dati.slice(12));
}

async function scarica(nome) {
    const r = await fetch(CARTELLA + nome, { cache: "force-cache" });
    if (!r.ok) throw new Error(`File piano non trovato (${nome})`);
    return r.arrayBuffer();
}

export class ChiaveMancante extends Error {
    constructor(m) { super(m); this.name = "ChiaveMancante"; }
}

async function leggiChiave() {
    const snap = await getDoc(DOC_CHIAVE());
    const b64 = snap.exists() ? snap.data().chiave : "";
    if (!b64) throw new ChiaveMancante("Chiave dei piani non ancora impostata");
    return importaChiave(b64);
}

function chiave() {
    if (!chiavePromise) chiavePromise = leggiChiave().catch((e) => { chiavePromise = null; throw e; });
    return chiavePromise;
}

// Prima configurazione: verifica che la chiave apra davvero i piani, poi la salva su Firebase.
export async function impostaChiave(b64) {
    const k = await importaChiave(b64);
    await decifra(await scarica("indice.bin"), k); // lancia un errore se la chiave è sbagliata
    await setDoc(DOC_CHIAVE(), { chiave: String(b64).trim(), updatedAt: serverTimestamp() }, { merge: true });
    chiavePromise = Promise.resolve(k);
    indicePromise = null;
}

export function caricaIndice() {
    if (!indicePromise) {
        indicePromise = (async () => {
            const k = await chiave();
            const testo = new TextDecoder().decode(await decifra(await scarica("indice.bin"), k));
            return JSON.parse(testo);
        })().catch((e) => { indicePromise = null; throw e; });
    }
    return indicePromise;
}

export async function immaginePagina(file) {
    if (!immaginiCache.has(file)) {
        immaginiCache.set(file, (async () => {
            const k = await chiave();
            const dati = await decifra(await scarica(file), k);
            return URL.createObjectURL(new Blob([dati], { type: "image/jpeg" }));
        })());
    }
    return immaginiCache.get(file);
}

// ---------- Assegnazioni venditore → piano ----------
export async function leggiAssegnazioni() {
    let base = {};
    try { base = (await caricaIndice()).assegnazioni || {}; } catch (e) { /* senza chiave uso solo Firebase */ }
    const snap = await getDoc(DOC_ASSEGNAZIONI());
    const salvate = snap.exists() ? (snap.data().venditori || {}) : {};
    return { ...base, ...salvate };
}

export async function salvaAssegnazione(venditore, piano) {
    const snap = await getDoc(DOC_ASSEGNAZIONI());
    const venditori = { ...(snap.exists() ? snap.data().venditori || {} : {}), [venditore]: piano };
    await setDoc(DOC_ASSEGNAZIONI(), { venditori, updatedAt: serverTimestamp() }, { merge: true });
}

// ---------- Tariffe personalizzate (piano Personalizzato / STD) ----------
export async function leggiTariffePersonalizzate() {
    const snap = await getDocs(collection(db, "tariffeVenditori"));
    return snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
}
export async function salvaTariffaPersonalizzata(t) {
    const id = t.firestoreId || `t${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    const dati = { venditore: t.venditore, gestore: t.gestore, voce: t.voce || "", gettone: Number(t.gettone) || 0, updatedAt: serverTimestamp() };
    await setDoc(doc(db, "tariffeVenditori", id), dati, { merge: true });
    return { firestoreId: id, ...dati };
}
export async function eliminaTariffaPersonalizzata(id) {
    await deleteDoc(doc(db, "tariffeVenditori", id));
}

// ---------- Ricerca gettoni ----------
export function chiaveGestore(nome) {
    const n = String(nome || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
    const alias = { magix: "magis", wind: "windtre", wind3: "windtre", enelenergia: "enel", eneldigital: "enel", duferco: "dufercoenergia", vivi: "vivienergia", upenergia: "upenergy", greenworld: "greenword" };
    return alias[n] || n;
}

export function importo(testo) {
    const m = String(testo || "").replace(/\./g, "").replace(",", ".").match(/-?\d+(\.\d+)?/);
    return m ? Number(m[0]) : NaN;
}

// Tutte le voci con un importo in euro di una pagina: {sezione, voce, colonna, valore}
export function vociPagina(pagina) {
    const voci = [];
    (pagina.sezioni || []).forEach((s) => {
        (s.righe || []).forEach((r) => {
            r.forEach((cella, i) => {
                if (i === 0 || !/€/.test(cella)) return;
                const valore = importo(cella);
                if (!Number.isFinite(valore) || valore <= 0) return;
                const colonna = s.colonne?.[i] || "Gettone";
                if (/^(NO RID|BOLLETTINO|DECOMMISSIONING)/i.test(colonna)) return;
                voci.push({ sezione: s.titolo, voce: r[0], colonna, valore, segmento: pagina.segmento || "", gestore: pagina.gestore });
            });
        });
    });
    return voci;
}

export function pagineGestore(indice, piano, gestore) {
    const k = chiaveGestore(gestore);
    if (!k) return [];
    return (indice.piani?.[piano] || []).filter((p) => {
        const g = chiaveGestore(p.gestore);
        return g === k || (k.length >= 4 && (g.startsWith(k) || k.startsWith(g)));
    });
}

function eResidenziale(v) {
    if (v.segmento && !/residenziale/i.test(v.segmento)) return false;
    return /RESIDENZIALE|^LUCE$|^GAS$|^FISSO$|^MOBILE$|PACK|^RESIDENZIALE/i.test(v.sezione) && !/BUSINESS|PMI|CONDOMINI|BORSA/i.test(v.sezione);
}

function perServizio(voci, servizio) {
    const s = String(servizio || "").toLowerCase();
    const res = voci.filter(eResidenziale);
    const trova = (parola) => {
        const lista = res.filter((v) => new RegExp(`\\b${parola}\\b`, "i").test(`${v.voce} ${v.sezione}`));
        const gettone = lista.filter((v) => /^GETTONE$/i.test(v.colonna) || lista.length === 1);
        return gettone.length === 1 ? gettone[0] : (lista.length === 1 ? lista[0] : null);
    };
    if (s === "luce") return trova("luce");
    if (s === "gas") return trova("gas");
    return null;
}

// Suggerimento per il form contratti.
export async function suggerimento(venditore, gestore, servizio) {
    const esito = { piano: "", voci: [], consigliato: null, descrizione: "" };
    if (!venditore) return esito;
    const assegnazioni = await leggiAssegnazioni();
    esito.piano = assegnazioni[venditore] || "";
    if (!gestore) return esito;

    if (esito.piano === "Personalizzato" || esito.piano === "STD") {
        const tariffe = (await leggiTariffePersonalizzate())
            .filter((t) => t.venditore === venditore && chiaveGestore(t.gestore) === chiaveGestore(gestore));
        esito.voci = tariffe.map((t) => ({ sezione: "Tariffa personalizzata", voce: t.voce || t.gestore, colonna: "Gettone", valore: Number(t.gettone) || 0 }));
        const s = String(servizio || "").toLowerCase();
        const match = esito.voci.filter((v) => !v.voce || v.voce.toLowerCase().includes(s.split(" ")[0]));
        if (match.length === 1) esito.consigliato = match[0];
        else if (esito.voci.length === 1) esito.consigliato = esito.voci[0];
        return esito;
    }
    if (!PIANI_TABELLARI.includes(esito.piano)) return esito;

    const indice = await caricaIndice();
    const pagine = pagineGestore(indice, esito.piano, gestore);
    esito.voci = pagine.flatMap(vociPagina);
    const s = String(servizio || "").toLowerCase().replace(/\s/g, "");
    if (s === "luce+gas") {
        const l = perServizio(esito.voci, "luce");
        const g = perServizio(esito.voci, "gas");
        if (l && g) esito.consigliato = { sezione: l.sezione, voce: "Luce + Gas", colonna: "Gettone", valore: l.valore + g.valore };
    } else {
        esito.consigliato = perServizio(esito.voci, s);
    }
    return esito;
}
