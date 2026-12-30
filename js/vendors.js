import { formatEuro, parseNumero } from "./formatters.js";
import { readCollection } from "./firebase-data.js";
import { getVendors, loadVendors, onVendorsChange, findVendor, canonicalVendorName, isVendorActive } from "./vendors-store.js";

// Elenco unico dei venditori (js/vendors-store.js): lo stesso usato da tutte le altre pagine.
let VENDITORI_REGISTRATI = getVendors();

function testo(valore){
    return String(valore || "").trim();
}

function numero(valore){
    return parseNumero(valore);
}

function escapeHtml(valore){
    return testo(valore)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function slugVenditore(nome){
    return encodeURIComponent(nome);
}

function iniziali(nome){
    return testo(nome)
        .split(" ")
        .map(parte => parte.charAt(0))
        .join("")
        .slice(0, 2)
        .toUpperCase();
}

function caricaContratti(){
    try{
        const dati = JSON.parse(localStorage.getItem("contrattiTopHouse"));

        if(Array.isArray(dati)){
            return dati;
        }
    }catch(error){}

    return [];
}

// Stato unico (Attivo / Non attivo): lo stesso della scheda venditore e della gestione qui sotto.
function statoVenditore(nome){
    return isVendorActive(nome, VENDITORI_REGISTRATI) ? "Attivo" : "Non attivo";
}

function badgeStatoVenditore(nome){

    const stato = statoVenditore(nome);

    if(stato === "Attivo"){
        return `<span class="badge ok">Attivo</span>`;
    }

    return `<span class="badge off">Non attivo</span>`;
}



function getContractCategory(contratto){
    const servizio = String(contratto.servizio || "")
        .toLowerCase()
        .replaceAll(" ", "")
        .replaceAll("_", "-");

    if(
        servizio === "luce" ||
        servizio === "gas" ||
        servizio === "luce+gas" ||
        servizio === "luce-gas" ||
        servizio === "lucegas"
    ){
        return "Commodity";
    }

    return "Extra Commodity";
}

function sommaCategoria(lista, categoria){
    return lista.filter(c => getContractCategory(c) === categoria)
        .reduce((totale, contratto) => totale + getContractUnits(contratto), 0);
}
function getContractUnits(contratto){
    const servizio = String(contratto.servizio || "").toLowerCase().replaceAll(" ", "");
    if(servizio === "luce+gas" || servizio === "luce-gas" || servizio === "lucegas"){
        return 2;
    }
    return 1;
}
function sommaUnita(lista){ return lista.reduce((totale, contratto) => totale + getContractUnits(contratto), 0); }

function calcolaMargine(contratto){

    if(contratto.stato !== "OK" && contratto.stato !== "Pagato"){
        return 0;
    }

    return numero(contratto.gettonePartner) - numero(contratto.gettoneVenditore);
}

function filtraPerMese(contratti){

    const meseSelezionato = document.getElementById("monthFilter").value;

    if(meseSelezionato === ""){
        return contratti;
    }

    return contratti.filter(contratto => {
        const meseContratto = testo(contratto.dataInserimento).slice(0, 7);
        return meseContratto === meseSelezionato;
    });
}

// "Venditore", "Venditore Lombardia"... sono venditori; "Direttore zona Italia", "POINT" no.
function eVenditore(venditore){
    return /^venditore/i.test(testo(venditore.ruolo));
}

function trovaVenditoreRegistrato(nome){
    return findVendor(nome, VENDITORI_REGISTRATI) || {
        nome: nome,
        zona: "-",
        ruolo: "Venditore",
        foto: ""
    };
}

function creaStatisticheVenditori(contratti){

    const statistiche = {};

    VENDITORI_REGISTRATI.forEach(venditore => {

        statistiche[venditore.nome] = {
            nome: venditore.nome,
            zona: venditore.zona,
            ruolo: venditore.ruolo,
            foto: venditore.foto,
            stato: statoVenditore(venditore.nome),
            totale: 0,
            ok: 0,
            ko: 0,
            storni: 0,
            provvigioniMaturate: 0,
            daPagare: 0,
            pagato: 0,
            margine: 0
        };

    });

    contratti.forEach(contratto => {

        // Stesso venditore scritto con maiuscole o spazi diversi: conta sulla stessa riga.
        const nomeVenditore = canonicalVendorName(contratto.venditore, VENDITORI_REGISTRATI);

        if(!nomeVenditore){
            return;
        }

        const registrato = trovaVenditoreRegistrato(nomeVenditore);

        if(!statistiche[nomeVenditore]){

            statistiche[nomeVenditore] = {
                nome: nomeVenditore,
                zona: registrato.zona,
                ruolo: registrato.ruolo,
                foto: registrato.foto,
                stato: statoVenditore(nomeVenditore),
                totale: 0,
                ok: 0,
                ko: 0,
                storni: 0,
                provvigioniMaturate: 0,
                daPagare: 0,
                pagato: 0,
                margine: 0
            };

        }

        statistiche[nomeVenditore].totale += getContractUnits(contratto);

        if(contratto.stato === "OK" || contratto.stato === "Pagato"){

            statistiche[nomeVenditore].ok += getContractUnits(contratto);

            statistiche[nomeVenditore].provvigioniMaturate += numero(contratto.gettoneVenditore);

            statistiche[nomeVenditore].margine += calcolaMargine(contratto);

            if(contratto.pagamentoVenditore === "Da pagare"){
                statistiche[nomeVenditore].daPagare += numero(contratto.gettoneVenditore);
            }

            if(contratto.pagamentoVenditore === "Pagato"){
                statistiche[nomeVenditore].pagato += numero(contratto.gettoneVenditore);
            }

        }

        if(contratto.stato === "KO"){
            statistiche[nomeVenditore].ko += getContractUnits(contratto);
        }

        if(contratto.stato === "Storno"){
            statistiche[nomeVenditore].storni += getContractUnits(contratto);
        }

    });

    return Object.values(statistiche);
}

function aggiornaCards(venditori){

    const totaleVenditori = VENDITORI_REGISTRATI.filter(v => v.attivo !== false).length;

    const totaleOk = venditori.reduce((totale, venditore) => totale + venditore.ok, 0);

    const totaleKo = venditori.reduce((totale, venditore) => totale + venditore.ko, 0);

    const totaleStorni = venditori.reduce((totale, venditore) => totale + venditore.storni, 0);

    const provvigioniMaturate = venditori.reduce((totale, venditore) => {
        return totale + venditore.provvigioniMaturate;
    }, 0);

    const daPagareVenditori = venditori.reduce((totale, venditore) => {
        return totale + venditore.daPagare;
    }, 0);

    const margineGenerato = venditori.reduce((totale, venditore) => {
        return totale + venditore.margine;
    }, 0);

    document.getElementById("totaleVenditoriRegistrati").innerText = totaleVenditori;
    document.getElementById("totaleOk").innerText = totaleOk;
    document.getElementById("totaleKo").innerText = totaleKo;
    document.getElementById("totaleStorni").innerText = totaleStorni;
    document.getElementById("provvigioniMaturate").innerText = formatEuro(provvigioniMaturate);
    document.getElementById("daPagareVenditori").innerText = formatEuro(daPagareVenditori);
    document.getElementById("margineGenerato").innerText = formatEuro(margineGenerato);
}

function renderClassificaVenditori(venditori){

    const tbody = document.getElementById("vendorsBody");

    tbody.innerHTML = "";

    const ordinati = [...venditori].sort((a, b) => {

        // Prima i venditori, poi le altre figure (direttori, point...).
        if(eVenditore(a) !== eVenditore(b)){
            return eVenditore(a) ? -1 : 1;
        }

        if(a.stato !== b.stato){
            return a.stato === "Attivo" ? -1 : 1;
        }

        if(b.ok !== a.ok){
            return b.ok - a.ok;
        }

        return b.provvigioniMaturate - a.provvigioniMaturate;

    });

    ordinati.forEach(venditore => {

        const row = document.createElement("tr");

        row.innerHTML = `
            <td>
                <strong>${escapeHtml(venditore.nome)}</strong><br>
                <small>${escapeHtml(venditore.ruolo)}</small>
            </td>
            <td>${badgeStatoVenditore(venditore.nome)}</td>
            <td>${escapeHtml(venditore.zona || "-")}</td>
            <td>${venditore.totale}</td>
            <td>${venditore.ok}</td>
            <td>${venditore.ko}</td>
            <td>${venditore.storni}</td>
            <td>${formatEuro(venditore.provvigioniMaturate)}</td>
            <td>${formatEuro(venditore.daPagare)}</td>
            <td>${formatEuro(venditore.pagato)}</td>
            <td>${formatEuro(venditore.margine)}</td>
            <td>
                <a class="mini-btn" href="vendor-detail.html?vendor=${slugVenditore(venditore.nome)}">
                    Apri Scheda
                </a>
            </td>
        `;

        tbody.appendChild(row);

    });

}

function aggiornaMigliorVenditore(venditori){

    const migliori = [...venditori]
        .filter(venditore =>
            venditore.ok > 0 &&
            venditore.stato === "Attivo" &&
            eVenditore(venditore)
        )
        .sort((a, b) => {

            if(b.ok !== a.ok){
                return b.ok - a.ok;
            }

            return b.provvigioniMaturate - a.provvigioniMaturate;

        });

    if(migliori.length === 0){

        document.getElementById("bestVendorName").innerText = "-";
        document.getElementById("bestVendorArea").innerText = "-";
        document.getElementById("bestVendorOk").innerText = "0";
        document.getElementById("bestVendorCommission").innerText = formatEuro(0);
        document.getElementById("bestVendorMargin").innerText = formatEuro(0);

        return;
    }

    const migliore = migliori[0];

    document.getElementById("bestVendorName").innerText = migliore.nome;
    document.getElementById("bestVendorArea").innerText = migliore.zona;
    document.getElementById("bestVendorOk").innerText = migliore.ok;
    document.getElementById("bestVendorCommission").innerText = formatEuro(migliore.provvigioniMaturate);
    document.getElementById("bestVendorMargin").innerText = formatEuro(migliore.margine);

}

function aggiornaPaginaVenditori(){

    const contratti = caricaContratti();

    const contrattiFiltrati = filtraPerMese(contratti);

    const statisticheVenditori = creaStatisticheVenditori(contrattiFiltrati);

    aggiornaCards(statisticheVenditori);

    renderClassificaVenditori(statisticheVenditori);

    aggiornaMigliorVenditore(statisticheVenditori);

}

document.getElementById("monthFilter").addEventListener("change", aggiornaPaginaVenditori);

// Ogni modifica fatta in "Figure commerciali registrate" (aggiunta, modifica, rimozione)
// aggiorna subito classifica, miglior venditore e contatori.
onVendorsChange(lista => {
    VENDITORI_REGISTRATI = lista;
    aggiornaPaginaVenditori();
});

async function inizializzaFirebase(){
    aggiornaPaginaVenditori(); // primo disegno con l'ultima copia salvata
    try{ await readCollection("contracts"); }catch(error){ console.error(error); }
    try{ VENDITORI_REGISTRATI = await loadVendors(); }catch(error){ console.error(error); }
    aggiornaPaginaVenditori();
}
inizializzaFirebase();
