import { formatEuro } from "./formatters.js";
import { readCollection } from "./firebase-data.js";
let VENDITORI_REGISTRATI = [
    {
        nome: "Antonio Attardi",
        zona: "Lombardia",
        ruolo: "Venditore",
        foto: "assets/vendors/antonio-attardi.png"
    },
    {
        nome: "Davide Marino",
        zona: "Praia a Mare",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Fabio Magnago",
        zona: "Empoli",
        ruolo: "Venditore",
        foto: "assets/vendors/fabio-magnago.png"
    },
    {
        nome: "Gabriele Straniero",
        zona: "Italia",
        ruolo: "Direttore zona Italia",
        foto: "assets/vendors/gabriele-straniero.png"
    },
    {
        nome: "Giuseppe Maresca",
        zona: "Empoli",
        ruolo: "Venditore",
        foto: "assets/vendors/giuseppe-maresca.png"
    },
    {
        nome: "Lamine Tall",
        zona: "Lombardia",
        ruolo: "Venditore Lombardia",
        foto: "assets/vendors/lamine-tall.png"
    },
    {
        nome: "Francesco Cecchini",
        zona: "Italia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Hajar Sadiq",
        zona: "Italia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Sarah Cavedo",
        zona: "Italia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Massimiliano Massironi",
        zona: "Italia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Dardan Gashi",
        zona: "Italia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Andrea Cerminare",
        zona: "Italia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Benedetto Cavallo",
        zona: "Italia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Morena Caccavo",
        zona: "Lombardia",
        ruolo: "Venditore",
        foto: ""
    },
    {
        nome: "Studio Cian",
        zona: "Cassano Magnago",
        ruolo: "Venditore",
        foto: ""
    }
];

function testo(valore){
    return String(valore || "").trim();
}

function numero(valore){
    return Number(valore || 0);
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
    const dati = JSON.parse(localStorage.getItem("contrattiTopHouse"));

    if(Array.isArray(dati)){
        return dati;
    }

    return [];
}

function caricaStatiVenditori(){
    const stati = JSON.parse(localStorage.getItem("statiVenditoriTopHouse"));

    if(stati && typeof stati === "object"){
        return stati;
    }

    return {};
}

function statoVenditore(nome){
    const stati = caricaStatiVenditori();

    return stati[nome] || "Attivo";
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

function trovaVenditoreRegistrato(nome){
    return VENDITORI_REGISTRATI.find(v => v.nome === nome) || {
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

        const nomeVenditore = testo(contratto.venditore);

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

    const totaleVenditori = VENDITORI_REGISTRATI.length;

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

        if(a.ruolo !== b.ruolo){
            return a.ruolo === "Venditore" ? -1 : 1;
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
                <strong>${venditore.nome}</strong><br>
                <small>${venditore.ruolo}</small>
            </td>
            <td>${badgeStatoVenditore(venditore.nome)}</td>
            <td>${venditore.zona}</td>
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
            venditore.ruolo === "Venditore"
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

function renderVenditoriRegistrati(){

    // La griglia con Modifica/Rimuovi è gestita da vendor-management.js: non sovrascriverla.
    if (window.__topHouseVendorManagement) return;

    const container = document.getElementById("registeredVendorsGrid");

    container.innerHTML = "";

    VENDITORI_REGISTRATI.forEach(venditore => {

        const card = document.createElement("a");

        card.className = "vendor-card-small";
        card.href = `vendor-detail.html?vendor=${slugVenditore(venditore.nome)}`;

        card.innerHTML = `
            <div class="vendor-avatar-small" data-initials="${iniziali(venditore.nome)}">
                <img src="${venditore.foto}" alt="${venditore.nome}" onerror="this.style.display='none'; this.parentElement.classList.add('no-photo');">
            </div>

            <div>
                <h4>${venditore.nome}</h4>
                <p>${venditore.zona} · ${venditore.ruolo}</p>
                ${badgeStatoVenditore(venditore.nome)}
                <br><br>
                <span>Apri scheda venditore</span>
            </div>
        `;

        container.appendChild(card);

    });

}

function aggiornaPaginaVenditori(){

    const contratti = caricaContratti();

    const contrattiFiltrati = filtraPerMese(contratti);

    const statisticheVenditori = creaStatisticheVenditori(contrattiFiltrati);

    aggiornaCards(statisticheVenditori);

    renderClassificaVenditori(statisticheVenditori);

    aggiornaMigliorVenditore(statisticheVenditori);

    renderVenditoriRegistrati();

}

document.getElementById("monthFilter").addEventListener("change", aggiornaPaginaVenditori);

async function caricaProfiliVenditori(){
    // I venditori aggiunti dal gestionale (collezione vendorProfiles) si uniscono all'elenco base.
    try{
        const profili = await readCollection("vendorProfiles");
        const base = new Map(VENDITORI_REGISTRATI.map(v => [v.nome.trim().toLowerCase(), v]));
        const validi = profili.filter(p => p && p.nome);
        if(!validi.length) return;
        const chiave = n => String(n).trim().toLowerCase();
        const inProfili = new Set(validi.map(p => chiave(p.nome)));
        const daProfili = validi.filter(p => p.attivo !== false).map(p => {
            const b = base.get(chiave(p.nome)) || {};
            return { nome: String(p.nome).trim(), zona: p.zona || b.zona || "-", ruolo: p.ruolo || b.ruolo || "Venditore", foto: p.foto || b.foto || "" };
        });
        // I venditori dell'elenco base che non sono in archivio restano (es. Massimiliano Massironi).
        const soloBase = VENDITORI_REGISTRATI.filter(v => !inProfili.has(chiave(v.nome)));
        VENDITORI_REGISTRATI = [...daProfili, ...soloBase];
    }catch(error){ console.error(error); }
}

async function inizializzaFirebase(){ try{ await readCollection("contracts"); await readCollection("vendorStatuses"); }catch(error){ console.error(error); } await caricaProfiliVenditori(); aggiornaPaginaVenditori(); }
inizializzaFirebase();
