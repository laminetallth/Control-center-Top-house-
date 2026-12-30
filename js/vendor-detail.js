import { formatEuro, parseNumero } from "./formatters.js";
import { readCollection } from "./firebase-data.js";
import { getVendors, loadVendors, onVendorsChange, findVendor, setVendorActive, vendorKey } from "./vendors-store.js";
import { normalizzaPartner } from "./partners-store.js";

function testo(valore){
    return String(valore || "").trim();
}

function numero(valore){
    return parseNumero(valore);
}

function getParametro(nome){
    const params = new URLSearchParams(window.location.search);
    return params.get(nome) || "";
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

function caricaAffiliati(){
    try{
        const dati = JSON.parse(localStorage.getItem("affiliatiTopHouse"));
        return Array.isArray(dati) ? dati : [];
    }catch(error){
        return [];
    }
}

function escapeHtml(valore){
    return testo(valore).replace(/[&<>'\"]/g, carattere => ({
        "&":"&amp;",
        "<":"&lt;",
        ">":"&gt;",
        "'":"&#39;",
        '\"':"&quot;"
    }[carattere]));
}

function badgeAffiliato(stato){
    const classe = testo(stato).toLowerCase().replaceAll(" ", "-");
    return `<span class="badge ${classe}">${escapeHtml(stato || "-")}</span>`;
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

function sommaUnita(lista){
    return lista.reduce((totale, contratto) => totale + getContractUnits(contratto), 0);
}

function calcolaMargine(contratto){

    if(contratto.stato !== "OK" && contratto.stato !== "Pagato"){
        return 0;
    }

    return numero(contratto.gettonePartner) - numero(contratto.gettoneVenditore);
}

// Il profilo arriva dall'anagrafica condivisa (js/vendors-store.js): stessi dati della pagina Venditori.
function trovaVenditore(nome, lista){
    return findVendor(nome, lista) || {
        nome: nome,
        zona: "-",
        ruolo: "Venditore",
        foto: "",
        attivo: true
    };
}

const parametroVenditore = testo(getParametro("vendor"));
let venditore = trovaVenditore(parametroVenditore, getVendors());
let nomeVenditore = venditore.nome;

function stessoVenditore(nome){
    return vendorKey(nome) === vendorKey(nomeVenditore);
}

const monthFilter = document.getElementById("monthFilter");

function filtraContrattiVenditore(){

    const tuttiContratti = caricaContratti();

    const meseSelezionato = monthFilter.value;

    return tuttiContratti.filter(contratto => {

        const matchVenditore = stessoVenditore(contratto.venditore);

        const meseContratto = testo(contratto.dataInserimento).slice(0, 7);

        const matchMese =
            meseSelezionato === "" ||
            meseContratto === meseSelezionato;

        return matchVenditore && matchMese;

    });
}

function filtraContrattiVenditoreSenzaMese(){

    const tuttiContratti = caricaContratti();

    return tuttiContratti.filter(contratto => {
        return stessoVenditore(contratto.venditore);
    });
}

function aggiornaProfilo(){

    document.getElementById("vendorName").innerText = venditore.nome || "-";
    document.getElementById("vendorRole").innerText = venditore.ruolo || "Venditore";
    document.getElementById("vendorArea").innerText = venditore.zona || "-";
    document.getElementById("vendorInitials").innerText = iniziali(venditore.nome);

    const photo = document.getElementById("vendorPhoto");
    const photoBox = document.getElementById("vendorPhotoBox");

    photoBox.classList.remove("no-photo");
    photo.style.display = "";

    if(venditore.foto){
        photo.src = venditore.foto;
        photo.alt = venditore.nome;

        photo.onerror = function(){
            photo.style.display = "none";
            photoBox.classList.add("no-photo");
        };
    }else{
        photo.style.display = "none";
        photoBox.classList.add("no-photo");
    }

    const statoAttuale = venditore.attivo === false ? "Non attivo" : "Attivo";

    const vendorInfoList = document.querySelector(".vendor-info-list");

    vendorInfoList.innerHTML = `
        <div>
            <strong>Regione / Zona</strong>
            <span>${escapeHtml(venditore.zona || "-")}</span>
        </div>

        <div>
            <strong>Ruolo</strong>
            <span>${escapeHtml(venditore.ruolo || "Venditore")}</span>
        </div>

        <div>
            <strong>Stato collaboratore</strong>
            <select id="vendorStatusSelect" style="padding:8px 12px; border-radius:12px; border:1px solid #ddd; font-weight:bold;">
                <option value="Attivo">Attivo</option>
                <option value="Non attivo">Non attivo</option>
            </select>
        </div>
    `;

    const statusSelect = document.getElementById("vendorStatusSelect");

    statusSelect.value = statoAttuale;

    statusSelect.disabled = !nomeVenditore;

    statusSelect.addEventListener("change", async function(){
        const scelto = statusSelect.value;
        statusSelect.disabled = true;
        try{
            // Vale per tutto il gestionale: pagina Venditori, Contratti, Provvigioni...
            await setVendorActive(nomeVenditore, scelto === "Attivo");
            alert("Stato aggiornato: " + scelto);
        }catch(error){
            console.error(error);
            statusSelect.value = scelto === "Attivo" ? "Non attivo" : "Attivo";
            alert("Impossibile salvare lo stato. Riprova.");
        }finally{
            statusSelect.disabled = false;
        }
    });
}

function filtraAffiliatiVenditore(){
    return caricaAffiliati().filter(affiliato => stessoVenditore(affiliato.venditoreCollegato || affiliato.venditore));
}

function renderAffiliatiVenditore(){
    const affiliati = filtraAffiliatiVenditore();
    const tbody = document.getElementById("vendorAffiliatesBody");

    document.getElementById("totaleAffiliati").innerText = affiliati.length;
    document.getElementById("affiliatiAttivi").innerText = affiliati.filter(a => a.stato === "Attivo").length;
    document.getElementById("affiliatiNonAttivi").innerText = affiliati.filter(a => a.stato === "Non attivo").length;
    document.getElementById("affiliatiInValutazione").innerText = affiliati.filter(a => a.stato === "In valutazione" || a.stato === "Da contattare").length;

    tbody.innerHTML = "";

    if(affiliati.length === 0){
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align:center; padding:30px; color:#6b7280; font-weight:bold;">
                    Nessun affiliato collegato a questo venditore.
                </td>
            </tr>
        `;
        return;
    }

    affiliati.forEach(affiliato => {
        const row = document.createElement("tr");
        row.innerHTML = `
            <td>${escapeHtml([affiliato.nomeAffiliato || affiliato.nomeAttivita, affiliato.cognomeRagioneSociale].filter(Boolean).join(" "))}</td>
            <td>${escapeHtml(affiliato.telefono)}</td>
            <td>${escapeHtml(affiliato.email)}</td>
            <td>${escapeHtml(affiliato.zona || affiliato.citta)}</td>
            <td>${badgeAffiliato(affiliato.stato)}</td>
            <td>${escapeHtml(affiliato.note)}</td>
        `;
        tbody.appendChild(row);
    });
}

function aggiornaCards(lista){

    const totale = sommaUnita(lista);

    const ok = sommaUnita(lista.filter(c => c.stato === "OK" || c.stato === "Pagato"));

    const ko = sommaUnita(lista.filter(c => c.stato === "KO"));

    const storni = sommaUnita(lista.filter(c => c.stato === "Storno"));

    const provvigioniMaturate = lista
        .filter(c => c.stato === "OK" || c.stato === "Pagato")
        .reduce((totale, c) => totale + numero(c.gettoneVenditore), 0);

    const daPagare = lista
        .filter(c =>
            (c.stato === "OK" || c.stato === "Pagato") &&
            c.pagamentoVenditore === "Da pagare"
        )
        .reduce((totale, c) => totale + numero(c.gettoneVenditore), 0);

    const margine = lista
        .filter(c => c.stato === "OK" || c.stato === "Pagato")
        .reduce((totale, c) => totale + calcolaMargine(c), 0);

    const okRate = totale > 0 ? Math.round((ok / totale) * 100) : 0;

    document.getElementById("totaleContratti").innerText = totale;
    document.getElementById("totaleCommodity").innerText = sommaCategoria(lista, "Commodity");
    document.getElementById("totaleExtraCommodity").innerText = sommaCategoria(lista, "Extra Commodity");
    document.getElementById("totaleOk").innerText = ok;
    document.getElementById("totaleKo").innerText = ko;
    document.getElementById("totaleStorni").innerText = storni;
    document.getElementById("provvigioniMaturate").innerText = formatEuro(provvigioniMaturate);
    document.getElementById("daPagare").innerText = formatEuro(daPagare);
    document.getElementById("margineGenerato").innerText = formatEuro(margine);

    document.getElementById("okRate").innerText = okRate + "%";
    document.getElementById("negativeCount").innerText = ko + storni;

    const selectedText = monthFilter.options[monthFilter.selectedIndex].text;
    document.getElementById("selectedMonthLabel").innerText = selectedText;
}

function renderContratti(lista){

    const tbody = document.getElementById("vendorContractsBody");

    tbody.innerHTML = "";

    if(lista.length === 0){

        const row = document.createElement("tr");

        row.innerHTML = `
            <td colspan="15" style="text-align:center; padding:30px; color:#6b7280; font-weight:bold;">
                Nessun contratto trovato per questo collaboratore.
            </td>
        `;

        tbody.appendChild(row);

        return;
    }

    lista.forEach(contratto => {

        const margine = calcolaMargine(contratto);

        const row = document.createElement("tr");

        row.innerHTML = `
            <td>${escapeHtml(contratto.id)}</td>
            <td>${escapeHtml(contratto.dataInserimento)}</td>
            <td>${escapeHtml(contratto.dataEsito)}</td>
            <td>${escapeHtml(contratto.nome)}</td>
            <td>${escapeHtml(contratto.cognome)}</td>
            <td>${escapeHtml(normalizzaPartner(contratto.partner))}</td>
            <td>${escapeHtml(contratto.gestore)}</td>
            <td>${escapeHtml(contratto.servizio)}</td>
            <td>${getContractCategory(contratto)}</td>
            <td>${escapeHtml(contratto.stato)}</td>
            <td>${formatEuro(contratto.gettonePartner || 0)}</td>
            <td>${formatEuro(contratto.gettoneVenditore || 0)}</td>
            <td>${formatEuro(margine)}</td>
            <td>${escapeHtml(contratto.pagamentoVenditore)}</td>
            <td>${escapeHtml(contratto.note)}</td>
        `;

        tbody.appendChild(row);

    });
}

function annoGrafico(){
    const scelto = testo(monthFilter.value).slice(0, 4);
    return /^\d{4}$/.test(scelto) ? scelto : String(new Date().getFullYear());
}

function creaDatiMensili(){

    const contratti = filtraContrattiVenditoreSenzaMese();

    // Anno del mese scelto nel filtro; con "Tutte le mensilità" l'anno in corso.
    const anno = annoGrafico();
    const etichette = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];
    const mesi = etichette.map((label, indice) => ({
        value: `${anno}-${String(indice + 1).padStart(2, "0")}`,
        label
    }));

    return mesi.map(mese => {

        const contrattiMese = contratti.filter(c => {
            return testo(c.dataInserimento).slice(0, 7) === mese.value;
        });

        return {
            mese: mese.label,
            totale: sommaUnita(contrattiMese),
            ok: sommaUnita(contrattiMese.filter(c => c.stato === "OK" || c.stato === "Pagato")),
            ko: sommaUnita(contrattiMese.filter(c => c.stato === "KO")),
            storni: sommaUnita(contrattiMese.filter(c => c.stato === "Storno")),
            provvigioni: contrattiMese
                .filter(c => c.stato === "OK" || c.stato === "Pagato")
                .reduce((totale, c) => totale + numero(c.gettoneVenditore), 0)
        };

    });
}

function renderGraficoMensile(){

    const container = document.getElementById("monthlyChart");

    const dati = creaDatiMensili();

    const maxValore = Math.max(
        1,
        ...dati.map(d => d.totale)
    );

    container.innerHTML = "";

    const titoloGrafico = container.closest(".box")?.querySelector(".section-title p");
    if(titoloGrafico){
        titoloGrafico.innerText = `Totale pratiche per mese · ${annoGrafico()}`;
    }

    dati.forEach(dato => {

        // Tutte le pratiche del mese, comprese quelle ancora inserite / in lavorazione.
        const totale = dato.totale;
        const altezza = Math.max(8, Math.round((totale / maxValore) * 150));

        const item = document.createElement("div");

        item.className = "chart-item";

        item.innerHTML = `
            <div class="chart-bar" style="height:${altezza}px;">
                <span>${totale}</span>
            </div>
            <strong>${dato.mese}</strong>
            <small>OK ${dato.ok} · KO ${dato.ko} · S ${dato.storni}</small>
        `;

        container.appendChild(item);

    });
}

function aggiornaPagina(){

    const lista = filtraContrattiVenditore();

    aggiornaCards(lista);

    renderContratti(lista);

    renderGraficoMensile();

    renderAffiliatiVenditore();
}

async function exportVendorExcel(){
    const lista = filtraContrattiVenditore();
    const meseSelezionato = monthFilter.options[monthFilter.selectedIndex].text;
    const dataExport = new Date().toLocaleDateString("it-IT");
    const totale = sommaUnita(lista);
    const commodity = sommaCategoria(lista, "Commodity");
    const extraCommodity = sommaCategoria(lista, "Extra Commodity");
    const ok = sommaUnita(lista.filter(c => c.stato === "OK" || c.stato === "Pagato"));
    const ko = sommaUnita(lista.filter(c => c.stato === "KO"));
    const storni = sommaUnita(lista.filter(c => c.stato === "Storno"));
    const lavorazione = sommaUnita(lista.filter(c => c.stato !== "OK" && c.stato !== "Pagato" && c.stato !== "KO" && c.stato !== "Storno"));
    const totaleDaPagare = lista.filter(c => (c.stato === "OK" || c.stato === "Pagato") && c.pagamentoVenditore === "Da pagare").reduce((t,c)=>t+numero(c.gettoneVenditore),0);
    const totalePagato = lista.filter(c => (c.stato === "OK" || c.stato === "Pagato") && c.pagamentoVenditore === "Pagato").reduce((t,c)=>t+numero(c.gettoneVenditore),0);
    const righe = lista.map(c => `<tr><td>${escapeHtml(c.dataInserimento)}</td><td>${escapeHtml([c.nome,c.cognome].filter(Boolean).join(" "))}</td><td>${escapeHtml(c.servizio)}</td><td>${getContractCategory(c)}</td><td>${escapeHtml(c.gestore)}</td><td>${escapeHtml(c.stato)}</td><td>${formatEuro(numero(c.gettoneVenditore))}</td><td>${escapeHtml(c.pagamentoVenditore)}</td><td>${escapeHtml(c.note)}</td></tr>`).join("") || `<tr><td colspan="9" class="empty">Nessun contratto trovato.</td></tr>`;
    const html = `<html><head><meta charset="UTF-8"><style>body{font-family:Arial;color:#081120}.header-report{border-bottom:4px solid #ff7b00;padding:18px 0;margin-bottom:18px}.logo{height:70px}.title{font-size:28px;font-weight:800;color:#d90429}.summary td{background:#f8fafc;border:1px solid #e5e7eb;padding:12px;font-weight:bold}.value{color:#ff7b00;font-size:20px}table{width:100%;border-collapse:collapse}th{background:#081120;color:white;padding:10px;text-align:left}td{border:1px solid #e5e7eb;padding:9px}</style></head><body><div class="header-report"><img class="logo" src="assets/logo-tophouse.png"><div class="title">Report Venditore - TOP HOUSE</div><div>Venditore: ${escapeHtml(venditore.nome)} | Periodo: ${escapeHtml(meseSelezionato)} | Generato: ${escapeHtml(dataExport)}</div></div><table class="summary"><tr><td>Contratti<br><span class="value">${totale}</span></td><td>Commodity<br><span class="value">${commodity}</span></td><td>Extra Commodity<br><span class="value">${extraCommodity}</span></td><td>OK<br><span class="value">${ok}</span></td><td>KO<br><span class="value">${ko}</span></td><td>Storni<br><span class="value">${storni}</span></td><td>In lavorazione<br><span class="value">${lavorazione}</span></td><td>Da pagare<br><span class="value">${formatEuro(totaleDaPagare)}</span></td><td>Pagato<br><span class="value">${formatEuro(totalePagato)}</span></td></tr></table><h2>Lista pratiche</h2><table><thead><tr><th>Data</th><th>Cliente</th><th>Servizio</th><th>Categoria</th><th>Gestore</th><th>Stato pratica</th><th>Gettone venditore</th><th>Stato pagamento venditore</th><th>Note</th></tr></thead><tbody>${righe}</tbody></table></body></html>`;
    const blob = new Blob([html], { type:"application/vnd.ms-excel;charset=utf-8;" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `report-venditore-${venditore.nome.toLowerCase().replaceAll(" ", "-")}-${monthFilter.value || new Date().toISOString().slice(0,7)}.xls`;
    link.click();
}

function printVendorReport(){
    window.print();
}

// I pulsanti della pagina usano onclick="...": le funzioni di un modulo vanno rese globali.
window.exportVendorExcel = exportVendorExcel;
window.printVendorReport = printVendorReport;

monthFilter.addEventListener("change", aggiornaPagina);

function applicaAnagrafica(lista){
    venditore = trovaVenditore(parametroVenditore, lista);
    nomeVenditore = venditore.nome;
    aggiornaProfilo();
}

// Modifiche fatte altrove (o in questa scheda) aggiornano subito il profilo.
onVendorsChange(applicaAnagrafica);

async function inizializzaFirebase(){
    aggiornaProfilo();
    aggiornaPagina(); // primo disegno con l'ultima copia salvata
    await Promise.all(["contracts", "affiliates"].map(nome => readCollection(nome).catch(error => console.error(error))));
    try{ applicaAnagrafica(await loadVendors()); }catch(error){ console.error(error); }
    aggiornaPagina();
}
inizializzaFirebase();
