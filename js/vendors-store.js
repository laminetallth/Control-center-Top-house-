// TOP HOUSE · anagrafica venditori condivisa
// Un solo elenco per tutto il gestionale: Venditori, Scheda venditore, Contratti, Provvigioni,
// Affiliati, Piani compensi, Inviti a fatturare e Impostazioni leggono e scrivono da qui.
// - L'elenco è: venditori storici (BASE_VENDORS) + raccolta Firebase "vendorProfiles".
// - Lo stato Attivo / Non attivo è uno solo (campo "attivo" del profilo), tenuto allineato
//   anche con la vecchia raccolta "vendorStatuses" usata dalla scheda venditore.
import {
    db, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch
} from "./firebase-config.js";
import { readCollection } from "./firebase-data.js";

export const BASE_VENDORS = [
    { nome: "Antonio Attardi", zona: "Lombardia", ruolo: "Venditore", foto: "assets/vendors/antonio-attardi.png" },
    { nome: "Davide Marino", zona: "Praia a Mare", ruolo: "Venditore", foto: "" },
    { nome: "Fabio Magnago", zona: "Empoli", ruolo: "Venditore", foto: "assets/vendors/fabio-magnago.png" },
    { nome: "Gabriele Straniero", zona: "Italia", ruolo: "Direttore zona Italia", foto: "assets/vendors/gabriele-straniero.png" },
    { nome: "Giuseppe Maresca", zona: "Empoli", ruolo: "Venditore", foto: "assets/vendors/giuseppe-maresca.png" },
    { nome: "Lamine Tall", zona: "Lombardia", ruolo: "Venditore Lombardia", foto: "assets/vendors/lamine-tall.png" },
    { nome: "Francesco Cecchini", zona: "Italia", ruolo: "Venditore", foto: "" },
    { nome: "Hajar Sadiq", zona: "Italia", ruolo: "Venditore", foto: "" },
    { nome: "Sarah Cavedo", zona: "Italia", ruolo: "Venditore", foto: "" },
    { nome: "Massimiliano Massironi", zona: "Italia", ruolo: "Venditore", foto: "" },
    { nome: "Dardan Gashi", zona: "Italia", ruolo: "Venditore", foto: "" },
    { nome: "Andrea Cerminare", zona: "Italia", ruolo: "Venditore", foto: "" },
    { nome: "Benedetto Cavallo", zona: "Italia", ruolo: "Venditore", foto: "" },
    { nome: "Morena Caccavo", zona: "Lombardia", ruolo: "Venditore", foto: "" },
    { nome: "Studio Cian", zona: "Cassano Magnago", ruolo: "Venditore", foto: "" },
    { nome: "Luigino Poste Private", zona: "Italia", ruolo: "POINT", foto: "" },
    { nome: "Cristal Bar", zona: "Italia", ruolo: "POINT", foto: "" }
];
export const BASE_VENDOR_NAMES = BASE_VENDORS.map((v) => v.nome);

const CACHE_KEY = "vendorProfilesTopHouse";
const STATUS_KEY = "statiVenditoriTopHouse";
const EVENTO = "topHouseVendorsChanged";

const testo = (v) => String(v ?? "").trim();
export const vendorKey = (nome) => testo(nome).toLowerCase().replace(/\s+/g, " ");
export function vendorDocId(nome) {
    return testo(nome).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `vendor-${Date.now()}`;
}
export function vendorInitials(nome) {
    return testo(nome).split(/\s+/).map((p) => p.charAt(0)).join("").slice(0, 2).toUpperCase();
}

function leggiLocale(chiave, predefinito) {
    try { const v = JSON.parse(localStorage.getItem(chiave)); return v ?? predefinito; } catch (e) { return predefinito; }
}
function scriviLocale(chiave, valore) {
    try { localStorage.setItem(chiave, JSON.stringify(valore)); } catch (e) { /* storage non disponibile */ }
}

// Unisce elenco storico, profili salvati e vecchi stati in un'unica lista senza doppioni.
function unisci(profili, stati) {
    const mappa = new Map();
    BASE_VENDORS.forEach((b) => {
        mappa.set(vendorKey(b.nome), { ...b, attivo: true, firestoreId: vendorDocId(b.nome), docIds: [], inArchivio: false });
    });
    (Array.isArray(profili) ? profili : []).forEach((p) => {
        if (!p || typeof p !== "object" || !testo(p.nome)) return;
        const k = vendorKey(p.nome);
        // Venditore storico rinominato: il vecchio nome non deve ricomparire.
        if (testo(p.sostituitoDa)) { if (!mappa.get(k)?.inArchivio) mappa.delete(k); return; }
        const prima = mappa.get(k);
        const idDoc = testo(p.firestoreId || p.id) || vendorDocId(p.nome);
        const idAtteso = vendorDocId(p.nome);
        const docIds = [...new Set([...(prima?.docIds || []), idDoc])];
        mappa.set(k, {
            nome: prima?.inArchivio ? prima.nome : testo(p.nome),
            zona: testo(p.zona) || prima?.zona || "",
            ruolo: testo(p.ruolo) || prima?.ruolo || "Venditore",
            foto: testo(p.foto) || prima?.foto || "",
            fatturazione: p.fatturazione || prima?.fatturazione || null,
            // Se lo stesso venditore è salvato in due documenti, basta un "Non attivo" per considerarlo tale.
            attivo: (prima?.inArchivio ? prima.attivo : true) && p.attivo !== false,
            firestoreId: docIds.includes(idAtteso) ? idAtteso : docIds[0],
            docIds,
            inArchivio: true
        });
    });
    Object.entries(stati && typeof stati === "object" ? stati : {}).forEach(([nome, stato]) => {
        const v = mappa.get(vendorKey(nome));
        if (v && stato === "Non attivo") v.attivo = false;
    });
    return [...mappa.values()].sort((a, b) => a.nome.localeCompare(b.nome, "it"));
}

let elenco = null;
let caricamento = null;
let sostituiti = []; // segnaposto dei venditori storici rinominati
const soloSostituiti = (profili) => (Array.isArray(profili) ? profili : []).filter((p) => p && testo(p.sostituitoDa));

function pubblica(lista) {
    elenco = lista;
    caricamento = Promise.resolve(lista);
    scriviLocale(CACHE_KEY, [...lista, ...sostituiti]);
    const stati = {};
    lista.forEach((v) => { stati[v.nome] = v.attivo ? "Attivo" : "Non attivo"; });
    scriviLocale(STATUS_KEY, stati);
    window.dispatchEvent(new CustomEvent(EVENTO, { detail: { vendors: lista } }));
    return lista;
}

// Elenco disponibile subito (ultima copia salvata nel browser), utile per il primo disegno della pagina.
export function getVendors() {
    if (elenco) return elenco;
    const copia = leggiLocale(CACHE_KEY, []);
    sostituiti = soloSostituiti(copia);
    return unisci(copia, leggiLocale(STATUS_KEY, {}));
}

// Elenco aggiornato da Firebase. Più chiamate nella stessa pagina condividono un solo caricamento.
export function loadVendors({ force = false } = {}) {
    if (caricamento && !force) return caricamento;
    caricamento = (async () => {
        let profili, stati;
        try { profili = await readCollection("vendorProfiles"); }
        catch (e) { console.warn("Profili venditori non raggiungibili: uso l'ultima copia salvata", e); profili = leggiLocale(CACHE_KEY, []); }
        try {
            const righe = await readCollection("vendorStatuses");
            stati = {};
            righe.forEach((r) => { const n = testo(r.venditore || r.localId || r.id || r.firestoreId); if (n) stati[n] = r.stato || r.status || "Attivo"; });
        } catch (e) { stati = leggiLocale(STATUS_KEY, {}); }
        sostituiti = soloSostituiti(profili).map((p) => ({ nome: p.nome, sostituitoDa: p.sostituitoDa }));
        return pubblica(unisci(profili, stati));
    })();
    return caricamento;
}

export function onVendorsChange(callback) {
    const ascolta = (e) => callback(e.detail.vendors);
    window.addEventListener(EVENTO, ascolta);
    return () => window.removeEventListener(EVENTO, ascolta);
}

export function findVendor(nome, lista = getVendors()) {
    let k = vendorKey(nome);
    // Un nome storico rinominato porta al venditore attuale (vecchi link e dati non ancora aggiornati).
    for (let passo = 0; k && passo < 5; passo += 1) {
        const trovato = lista.find((v) => vendorKey(v.nome) === k);
        if (trovato) return trovato;
        const vecchio = sostituiti.find((p) => vendorKey(p.nome) === k);
        if (!vecchio) return null;
        k = vendorKey(vecchio.sostituitoDa);
    }
    return null;
}
// Nome "ufficiale" di un venditore scritto con maiuscole/spazi diversi nei contratti.
export function canonicalVendorName(nome, lista = getVendors()) {
    return findVendor(nome, lista)?.nome || testo(nome);
}
export function isVendorActive(nome, lista = getVendors()) {
    const v = findVendor(nome, lista);
    return v ? v.attivo !== false : true;
}

// Compatibile con il vecchio readVendorNames di firebase-data.js.
export async function readVendorNames(baseNames = []) {
    let lista;
    try { lista = await loadVendors(); } catch (e) { lista = getVendors(); }
    const inattivi = new Set(lista.filter((v) => v.attivo === false).map((v) => vendorKey(v.nome)));
    const nomi = new Map(lista.map((v) => [vendorKey(v.nome), v.nome]));
    baseNames.map(testo).filter(Boolean).forEach((n) => { if (!nomi.has(vendorKey(n))) nomi.set(vendorKey(n), n); });
    const tutti = [...nomi.values()].sort((a, b) => a.localeCompare(b, "it"));
    return { tutti, attivi: tutti.filter((n) => !inattivi.has(vendorKey(n))) };
}

function datiProfilo(v) {
    const id = v.firestoreId || vendorDocId(v.nome);
    return {
        id, localId: id, firestoreId: id,
        nome: testo(v.nome), zona: testo(v.zona), ruolo: testo(v.ruolo) || "Venditore", foto: testo(v.foto),
        attivo: v.attivo !== false, sostituitoDa: null, updatedAt: serverTimestamp()
    };
}
async function scriviStato(nome, attivo) {
    await setDoc(doc(db, "vendorStatuses", testo(nome).replaceAll("/", "-")), {
        id: nome, localId: nome, venditore: nome, stato: attivo ? "Attivo" : "Non attivo", updatedAt: serverTimestamp()
    }, { merge: true });
}
function aggiornaInElenco(vecchioNome, nuovo) {
    const lista = getVendors().filter((v) => vendorKey(v.nome) !== vendorKey(vecchioNome) && vendorKey(v.nome) !== vendorKey(nuovo.nome));
    lista.push(nuovo);
    return pubblica(lista.sort((a, b) => a.nome.localeCompare(b.nome, "it")));
}

// Attiva / disattiva un venditore: vale per tutte le pagine.
export async function setVendorActive(nome, attivo) {
    const lista = await loadVendors();
    const v = findVendor(nome, lista) || { nome: testo(nome), zona: "", ruolo: "Venditore", foto: "", docIds: [] };
    const ids = [...new Set([v.firestoreId || vendorDocId(v.nome), ...(v.docIds || [])])];
    const nuovo = { ...v, attivo: !!attivo, firestoreId: ids[0], docIds: ids, inArchivio: true };
    for (const id of ids) {
        await setDoc(doc(db, "vendorProfiles", id), { ...datiProfilo({ ...nuovo, firestoreId: id }) }, { merge: true });
    }
    await scriviStato(nuovo.nome, nuovo.attivo);
    aggiornaInElenco(v.nome, nuovo);
    return nuovo;
}

// Quanti dati collegati portano ancora il vecchio nome (per avvisare prima di rinominare).
export function countVendorReferences(nome) {
    const k = vendorKey(nome);
    const contratti = leggiLocale("contrattiTopHouse", []);
    const affiliati = leggiLocale("affiliatiTopHouse", []);
    return {
        contratti: (Array.isArray(contratti) ? contratti : []).filter((c) => vendorKey(c?.venditore) === k).length,
        affiliati: (Array.isArray(affiliati) ? affiliati : []).filter((a) => vendorKey(a?.venditoreCollegato || a?.venditore) === k).length
    };
}

async function aggiornaInBlocchi(riferimenti, modifiche) {
    for (let i = 0; i < riferimenti.length; i += 400) {
        const batch = writeBatch(db);
        riferimenti.slice(i, i + 400).forEach((ref) => batch.set(ref, { ...modifiche, updatedAt: serverTimestamp() }, { merge: true }));
        await batch.commit();
    }
}

// Rinomina il venditore ovunque: contratti, affiliati, piani, tariffe e inviti a fatturare.
async function rinominaRiferimenti(vecchio, nuovo) {
    const k = vendorKey(vecchio);
    const esito = { contratti: 0, affiliati: 0 };

    const contratti = await getDocs(collection(db, "contracts"));
    const daAggiornare = contratti.docs.filter((d) => vendorKey(d.data().venditore) === k).map((d) => d.ref);
    await aggiornaInBlocchi(daAggiornare, { venditore: nuovo });
    esito.contratti = daAggiornare.length;

    const affiliati = await getDocs(collection(db, "affiliates"));
    for (const d of affiliati.docs) {
        const dati = d.data();
        if (vendorKey(dati.venditoreCollegato || dati.venditore) !== k) continue;
        await setDoc(d.ref, { venditoreCollegato: nuovo, ...(dati.venditore ? { venditore: nuovo } : {}), updatedAt: serverTimestamp() }, { merge: true });
        esito.affiliati += 1;
    }

    const tariffe = await getDocs(collection(db, "tariffeVenditori"));
    await aggiornaInBlocchi(tariffe.docs.filter((d) => vendorKey(d.data().venditore) === k).map((d) => d.ref), { venditore: nuovo });

    const refPiani = doc(db, "impostazioni", "pianiAssegnazioni");
    const piani = await getDoc(refPiani);
    if (piani.exists()) {
        const mappa = { ...(piani.data().venditori || {}) };
        const chiaveVecchia = Object.keys(mappa).find((n) => vendorKey(n) === k);
        if (chiaveVecchia) {
            mappa[nuovo] = mappa[chiaveVecchia];
            if (chiaveVecchia !== nuovo) delete mappa[chiaveVecchia];
            await updateDoc(refPiani, { venditori: mappa, updatedAt: serverTimestamp() });
        }
    }

    const inviti = await getDocs(collection(db, "invitiVoci"));
    for (const d of inviti.docs) {
        const dati = d.data();
        if (vendorKey(dati.venditore) !== k) continue;
        const nuovoId = `${vendorDocId(nuovo)}__${dati.da || "inizio"}__${dati.a || "fine"}`;
        await setDoc(doc(db, "invitiVoci", nuovoId), { ...dati, venditore: nuovo, updatedAt: serverTimestamp() });
        if (nuovoId !== d.id) await deleteDoc(d.ref);
    }

    try { await deleteDoc(doc(db, "vendorStatuses", testo(vecchio).replaceAll("/", "-"))); } catch (e) { /* non presente */ }

    // Riallinea le copie locali usate dalle altre pagine.
    await Promise.all(["contracts", "affiliates"].map((c) => readCollection(c).catch(() => null)));
    return esito;
}

// Crea o aggiorna un venditore. Se cambia il nome, il cambio viene portato su tutti i dati collegati.
export async function saveVendor(originale, dati) {
    const lista = await loadVendors();
    const nome = testo(dati.nome).replace(/\s+/g, " ");
    if (!nome) throw Object.assign(new Error("Nome mancante"), { code: "nome-mancante" });
    const esistente = findVendor(nome, lista);
    const precedente = originale ? findVendor(originale.nome, lista) || originale : null;
    if (esistente && (!precedente || vendorKey(esistente.nome) !== vendorKey(precedente.nome))) {
        throw Object.assign(new Error(`${esistente.nome} è già in elenco`), { code: "duplicato" });
    }

    const rinomina = !!precedente && precedente.nome !== nome;
    const cambioChiave = rinomina && vendorKey(precedente.nome) !== vendorKey(nome);
    const idNuovo = !precedente || cambioChiave ? vendorDocId(nome) : (precedente.firestoreId || vendorDocId(nome));
    const nuovo = {
        nome, zona: testo(dati.zona), ruolo: testo(dati.ruolo) || "Venditore", foto: testo(dati.foto),
        attivo: dati.attivo !== false, fatturazione: precedente?.fatturazione || null,
        firestoreId: idNuovo, docIds: [idNuovo], inArchivio: true
    };

    let esito = { contratti: 0, affiliati: 0 };
    const idVecchi = precedente ? [...new Set([precedente.firestoreId, ...(precedente.docIds || [])].filter(Boolean))] : [];
    if (cambioChiave) {
        // Il documento del profilo ha per id il nome: lo sposto portandomi dietro i dati di fatturazione.
        let fatturazione = nuovo.fatturazione;
        for (const id of idVecchi) {
            const snap = await getDoc(doc(db, "vendorProfiles", id));
            if (snap.exists() && snap.data().fatturazione && !fatturazione) fatturazione = snap.data().fatturazione;
        }
        nuovo.fatturazione = fatturazione || null;
        await setDoc(doc(db, "vendorProfiles", idNuovo), { ...datiProfilo(nuovo), ...(fatturazione ? { fatturazione } : {}) }, { merge: true });
        const storico = BASE_VENDORS.some((b) => vendorKey(b.nome) === vendorKey(precedente.nome));
        for (const id of idVecchi) { if (id !== idNuovo) await deleteDoc(doc(db, "vendorProfiles", id)); }
        if (storico) {
            // Segnaposto: evita che il vecchio nome dell'elenco storico torni in lista.
            const segnaposto = { nome: precedente.nome, sostituitoDa: nome };
            await setDoc(doc(db, "vendorProfiles", vendorDocId(precedente.nome)), { ...segnaposto, attivo: false, updatedAt: serverTimestamp() });
            sostituiti = [...sostituiti.filter((p) => vendorKey(p.nome) !== vendorKey(precedente.nome)), segnaposto];
        }

    } else {
        const ids = idVecchi.length ? idVecchi : [idNuovo];
        nuovo.docIds = ids;
        nuovo.firestoreId = ids.includes(idNuovo) ? idNuovo : ids[0];
        for (const id of ids) {
            await setDoc(doc(db, "vendorProfiles", id), datiProfilo({ ...nuovo, firestoreId: id }), { merge: true });
        }
    }
    if (rinomina) esito = await rinominaRiferimenti(precedente.nome, nome);
    await scriviStato(nome, nuovo.attivo);
    sostituiti = sostituiti.filter((p) => vendorKey(p.nome) !== vendorKey(nome));
    aggiornaInElenco(precedente ? precedente.nome : nome, nuovo);
    return { vendor: nuovo, rinominato: rinomina, ...esito };
}
