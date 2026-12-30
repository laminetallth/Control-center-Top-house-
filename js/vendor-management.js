// Gestione "Figure commerciali registrate" (aggiungi, modifica, rimuovi/riattiva).
// I dati vivono in js/vendors-store.js: ogni modifica fatta qui vale per tutto il gestionale.
import {
  getVendors, loadVendors, onVendorsChange, saveVendor, setVendorActive, countVendorReferences, vendorInitials, vendorKey
} from "./vendors-store.js";

(() => {
  "use strict";
  window.__topHouseVendorManagement = true;

  const esc = v => String(v ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  const UI = () => window.TopHouseUI || { toast: m => console.log(m), conferma: async m => window.confirm(m) };

  let vendors = getVendors();

  function render() {
    const container = document.getElementById("registeredVendorsGrid");
    if (!container) return;
    container.innerHTML = "";
    const active = vendors.filter(v => v.attivo !== false);
    const inactive = vendors.filter(v => v.attivo === false);
    [...active, ...inactive].forEach(v => {
      const card = document.createElement("div");
      const scheda = `vendor-detail.html?vendor=${encodeURIComponent(v.nome)}`;
      card.className = `vendor-card-small vendor-management-card ${v.attivo === false ? "vendor-inactive" : ""}`;
      card.innerHTML = `
        <a class="vendor-avatar-small ${v.foto ? "" : "no-photo"}" data-initials="${esc(vendorInitials(v.nome))}" href="${esc(scheda)}" aria-label="Apri la scheda di ${esc(v.nome)}">
          ${v.foto ? `<img src="${esc(v.foto)}" alt="${esc(v.nome)}" onerror="this.style.display='none';this.parentElement.classList.add('no-photo')">` : ""}
        </a>
        <div class="vendor-management-info">
          <h4><a href="${esc(scheda)}">${esc(v.nome)}</a></h4>
          <p>${esc(v.zona || "-")} · ${esc(v.ruolo || "Venditore")}</p>
          <span class="badge ${v.attivo === false ? "off" : "ok"}">${v.attivo === false ? "Non attivo" : "Attivo"}</span>
          <div class="vendor-management-actions">
            <a class="mini-btn" href="${esc(scheda)}">Apri scheda</a>
            <button type="button" class="mini-btn" data-edit="${esc(vendorKey(v.nome))}">✏️ Modifica</button>
            <button type="button" class="mini-btn danger" data-toggle="${esc(vendorKey(v.nome))}">${v.attivo === false ? "↩️ Riattiva" : "🗑️ Rimuovi"}</button>
          </div>
        </div>`;
      container.appendChild(card);
    });
    const trova = chiave => vendors.find(v => vendorKey(v.nome) === chiave);
    container.querySelectorAll("[data-edit]").forEach(b => b.addEventListener("click", () => openModal(trova(b.dataset.edit))));
    container.querySelectorAll("[data-toggle]").forEach(b => b.addEventListener("click", () => toggleVendor(trova(b.dataset.toggle))));
  }

  function installUI() {
    if (document.getElementById("addVendorBtn")) return;
    const section = document.getElementById("registeredVendorsGrid")?.closest(".box");
    if (!section) return;
    const title = section.querySelector(".section-title");
    const btn = document.createElement("button");
    btn.type = "button"; btn.id = "addVendorBtn"; btn.className = "mini-btn vendor-add-btn"; btn.textContent = "＋ Aggiungi venditore";
    title?.appendChild(btn); btn.addEventListener("click", () => openModal(null));

    const style = document.createElement("style");
    style.textContent = `
      .vendor-management-card{display:flex;gap:16px;align-items:flex-start;position:relative}
      .vendor-management-card .vendor-avatar-small{text-decoration:none}
      .vendor-management-info{flex:1;min-width:0}.vendor-management-info h4 a{color:inherit;text-decoration:none}
      .vendor-management-info h4 a:hover{text-decoration:underline}
      .vendor-management-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}
      .vendor-management-actions .danger{border-color:#fecaca;color:#b91c1c}.vendor-inactive{opacity:.62}
      .vendor-add-btn{margin-left:auto}.vendor-management-modal{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:20px;z-index:9999}
      .vendor-management-modal .modal-card{background:#fff;border-radius:18px;max-width:560px;width:100%;padding:24px;box-shadow:0 24px 70px rgba(0,0,0,.25)}
      .vendor-form-grid{display:grid;grid-template-columns:1fr 1fr;gap:14px}.vendor-form-grid .full{grid-column:1/-1}.vendor-form-grid label{font-weight:700;font-size:13px;color:#374151;display:flex;flex-direction:column;gap:6px}.vendor-form-grid input,.vendor-form-grid select{padding:11px;border:1px solid #d1d5db;border-radius:10px;font:inherit}.vendor-modal-actions{display:flex;justify-content:flex-end;gap:10px;margin-top:20px}
      @media(max-width:650px){.vendor-form-grid{grid-template-columns:1fr}.vendor-form-grid .full{grid-column:auto}}
    `;
    document.head.appendChild(style);
  }

  function openModal(vendor) {
    document.getElementById("vendorManagementModal")?.remove();
    const modal = document.createElement("div"); modal.id = "vendorManagementModal"; modal.className = "vendor-management-modal";
    const v = vendor || { nome:"", zona:"", ruolo:"Venditore", foto:"", attivo:true };
    modal.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true"><h2>${vendor ? "Modifica venditore" : "Aggiungi venditore"}</h2><p>${vendor ? "Se cambi il nome, viene aggiornato anche nei contratti e negli altri dati collegati." : "Il nuovo venditore sarà disponibile in tutte le pagine del gestionale."}</p><form id="vendorManagementForm"><div class="vendor-form-grid"><label>Nome e cognome<input name="nome" required value="${esc(v.nome)}"></label><label>Zona<input name="zona" value="${esc(v.zona)}"></label><label>Ruolo<input name="ruolo" value="${esc(v.ruolo)}"></label><label>Foto (URL o percorso)<input name="foto" value="${esc(v.foto)}" placeholder="assets/vendors/nome.png"></label><label class="full">Stato<select name="attivo"><option value="true" ${v.attivo !== false ? "selected" : ""}>Attivo</option><option value="false" ${v.attivo === false ? "selected" : ""}>Non attivo</option></select></label></div><div class="vendor-modal-actions"><button type="button" class="mini-btn" id="vendorCancel">Annulla</button><button type="submit" class="mini-btn">Salva venditore</button></div></form></div>`;
    document.body.appendChild(modal);
    modal.querySelector("#vendorCancel").onclick = () => modal.remove();
    modal.addEventListener("click", e => { if (e.target === modal) modal.remove(); });
    modal.querySelector("input[name=nome]").focus();
    modal.querySelector("form").addEventListener("submit", async e => {
      e.preventDefault(); const fd = new FormData(e.currentTarget); const name = String(fd.get("nome") || "").trim().replace(/\s+/g, " ");
      if (!name) return;
      const data = { nome:name, zona:String(fd.get("zona")||"").trim(), ruolo:String(fd.get("ruolo")||"").trim() || "Venditore", foto:String(fd.get("foto")||"").trim(), attivo:fd.get("attivo") === "true" };
      if (vendor && vendor.nome !== name) {
        const rif = countVendorReferences(vendor.nome);
        const dettagli = [rif.contratti ? `${rif.contratti} contratti` : "", rif.affiliati ? `${rif.affiliati} affiliati` : ""].filter(Boolean).join(" e ");
        const ok = await UI().conferma(`Rinominare ${vendor.nome} in ${name}?${dettagli ? ` Il nuovo nome verrà scritto anche su ${dettagli} collegati,` : " Il nuovo nome verrà riportato"} oltre che su piani compensi e inviti a fatturare.`, { titolo: "Cambiare nome al venditore?", ok: "Rinomina ovunque" });
        if (!ok) return;
      }
      const submit = modal.querySelector("button[type=submit]"); submit.disabled=true; submit.textContent="Salvataggio...";
      try {
        const esito = await saveVendor(vendor, data);
        modal.remove();
        UI().toast(esito.rinominato ? `${name} salvato · ${esito.contratti} contratti aggiornati` : `${name} salvato`);
      } catch (err) {
        console.error(err);
        UI().toast(err?.code === "duplicato" ? `${err.message}: scegli un altro nome o modifica quello esistente.` : "Impossibile salvare il venditore. Riprova.", "error", 5000);
        submit.disabled=false; submit.textContent="Salva venditore";
      }
    });
  }

  async function toggleVendor(vendor) {
    if (!vendor) return;
    const removing = vendor.attivo !== false;
    const ok = await UI().conferma(removing ? `Rimuovere ${vendor.nome} dai venditori attivi? Lo storico dei contratti resta intatto e potrai riattivarlo quando vuoi.` : `Riattivare ${vendor.nome}?`, { titolo: removing ? "Rimuovere il venditore?" : "Riattivare il venditore?", ok: removing ? "Rimuovi" : "Riattiva", pericolo: removing });
    if (!ok) return;
    try { await setVendorActive(vendor.nome, !removing); UI().toast(removing ? `${vendor.nome} non è più tra i venditori attivi` : `${vendor.nome} riattivato`); }
    catch (e) { console.error(e); UI().toast("Impossibile aggiornare lo stato del venditore.", "error"); }
  }

  async function start() {
    installUI();
    render();
    onVendorsChange(lista => { vendors = lista; render(); });
    try { vendors = await loadVendors(); } catch (e) { console.error(e); }
    render();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
