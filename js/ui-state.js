// TOP HOUSE · memoria dell'interfaccia
// - Ricorda i filtri di ogni pagina (anche dopo un salvataggio o un ricaricamento).
// - Il mese scelto resta lo stesso passando da una pagina all'altra.
// - Ripristina la posizione di scorrimento dopo un ricaricamento.
// - Avvisi non bloccanti (toast) e finestre di conferma eleganti.
(function () {
    "use strict";

    const PAGINA = (() => {
        const p = window.location.pathname || "";
        return decodeURIComponent(p.substring(p.lastIndexOf("/") + 1)) || "index.html";
    })();
    const CONDIVISI = new Set(["monthFilter"]);
    const ESCLUSI = new Set(["percentualeVenditore"]);

    function chiave(id) {
        return CONDIVISI.has(id) ? `th:filtro:${id}` : `th:filtro:${PAGINA}:${id}`;
    }
    function leggi(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function scrivi(k, v) { try { if (v === "" || v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* storage non disponibile */ } }

    function eFiltro(el) {
        if (!el || !el.id || ESCLUSI.has(el.id)) return false;
        if (el.closest("form, dialog, .th-drawer")) return false;
        if (!/^(SELECT|INPUT)$/.test(el.tagName)) return false;
        if (el.tagName === "INPUT" && !/^(text|search|date|month)$/.test(el.type || "text")) return false;
        return /Filter$|^search|^month/i.test(el.id) || !!el.closest(".filters-area, .th-filters");
    }

    const ripristinati = new WeakSet();
    let ripristinoInCorso = false;

    function applica(el) {
        const salvato = leggi(chiave(el.id));
        if (salvato == null || el.value === salvato) { ripristinati.add(el); return; }
        if (el.tagName === "SELECT" && ![...el.options].some(o => o.value === salvato)) return; // opzioni non ancora caricate
        ripristinoInCorso = true;
        el.value = salvato;
        el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
        ripristinoInCorso = false;
        ripristinati.add(el);
    }

    function collega(el) {
        if (!eFiltro(el) || el.dataset.thState) return;
        el.dataset.thState = "1";
        const salva = () => { if (!ripristinoInCorso) scrivi(chiave(el.id), el.value); };
        el.addEventListener("change", salva);
        el.addEventListener("input", salva);
        applica(el);
        if (el.tagName === "SELECT") {
            // Le pagine caricano le voci (venditori, partner...) dopo: riapplico il filtro appena compaiono.
            new MutationObserver(() => {
                const salvato = leggi(chiave(el.id));
                if (salvato != null && el.value !== salvato) applica(el);
            }).observe(el, { childList: true });
        }
    }

    function scansiona() {
        document.querySelectorAll("select[id], input[id]").forEach(collega);
    }

    // Pulsanti "Reset filtri": cancellano anche la memoria della pagina.
    document.addEventListener("click", (e) => {
        const b = e.target.closest("button, a");
        if (!b) return;
        const t = (b.textContent || "").toLowerCase();
        if (/reset filtri|azzera filtri|resetfilters/i.test(t + " " + (b.id || ""))) {
            setTimeout(() => {
                document.querySelectorAll("[data-th-state]").forEach(el => {
                    if (!CONDIVISI.has(el.id)) scrivi(chiave(el.id), "");
                    else scrivi(chiave(el.id), el.value);
                });
            }, 0);
        }
    }, true);

    // Posizione di scorrimento
    const SCROLL_KEY = `th:scroll:${PAGINA}${window.location.search}`;
    window.addEventListener("pagehide", () => {
        try { sessionStorage.setItem(SCROLL_KEY, String(window.scrollY)); } catch (e) { /* ignore */ }
    });
    function ripristinaScroll() {
        let y = 0;
        try { y = Number(sessionStorage.getItem(SCROLL_KEY) || 0); sessionStorage.removeItem(SCROLL_KEY); } catch (e) { return; }
        if (!y) return;
        const inizio = Date.now();
        (function prova() {
            if (document.documentElement.scrollHeight - window.innerHeight >= y - 4) { window.scrollTo(0, y); return; }
            if (Date.now() - inizio < 4000) setTimeout(prova, 120);
        })();
    }

    // Toast e conferme
    function toast(messaggio, tipo = "success", durata = 3200) {
        let box = document.getElementById("thToasts");
        if (!box) {
            box = document.createElement("div");
            box.id = "thToasts";
            box.className = "th-toasts";
            box.setAttribute("aria-live", "polite");
            document.body.appendChild(box);
        }
        const el = document.createElement("div");
        el.className = `th-toast ${tipo}`;
        el.textContent = messaggio;
        box.appendChild(el);
        requestAnimationFrame(() => el.classList.add("visible"));
        setTimeout(() => { el.classList.remove("visible"); setTimeout(() => el.remove(), 300); }, durata);
    }

    function conferma(messaggio, opzioni = {}) {
        return new Promise((resolve) => {
            const dlg = document.createElement("div");
            dlg.className = "th-confirm-backdrop";
            dlg.innerHTML = `
                <div class="th-confirm" role="alertdialog" aria-modal="true">
                    <h3></h3>
                    <p></p>
                    <div class="th-confirm-actions">
                        <button type="button" class="th-btn ghost" data-r="0">Annulla</button>
                        <button type="button" class="th-btn ${opzioni.pericolo ? "danger" : "primary"}" data-r="1"></button>
                    </div>
                </div>`;
            dlg.querySelector("h3").textContent = opzioni.titolo || "Conferma";
            dlg.querySelector("p").textContent = messaggio;
            dlg.querySelector('[data-r="1"]').textContent = opzioni.ok || "Conferma";
            const chiudi = (r) => { dlg.remove(); document.removeEventListener("keydown", tasti); resolve(r); };
            const tasti = (e) => { if (e.key === "Escape") chiudi(false); if (e.key === "Enter") chiudi(true); };
            dlg.addEventListener("click", (e) => {
                if (e.target === dlg) return chiudi(false);
                const b = e.target.closest("[data-r]");
                if (b) chiudi(b.dataset.r === "1");
            });
            document.addEventListener("keydown", tasti);
            document.body.appendChild(dlg);
            dlg.querySelector('[data-r="1"]').focus();
        });
    }

    window.TopHouseUI = { toast, conferma, chiaveFiltro: chiave };
    // alert() blocca la pagina: lo sostituisco con un avviso discreto.
    window.alert = (m) => toast(String(m ?? ""), /impossibil|errore|non /i.test(String(m)) ? "error" : "info", 4200);

    function avvia() {
        scansiona();
        let programmato = false;
        new MutationObserver(() => {
            if (programmato) return;
            programmato = true;
            requestAnimationFrame(() => { programmato = false; scansiona(); });
        }).observe(document.body, { childList: true, subtree: true });
        ripristinaScroll();
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", avvia, { once: true });
    else avvia();
})();
