import { auth, onAuthStateChanged } from "./firebase-config.js";

onAuthStateChanged(auth, (user) => {
    if (!user) {
        const p = window.location.pathname;
        const pagina = p.substring(p.lastIndexOf("/") + 1) || "index.html";
        window.location.replace(`login.html?next=${encodeURIComponent(pagina + window.location.search + window.location.hash)}`);
        return;
    }

    window.topHouseCurrentUser = user;
    window.dispatchEvent(new CustomEvent("topHouseAuthReady", { detail: { user } }));

    const userEmailSlot = document.getElementById("userEmail");
    if (userEmailSlot) {
        userEmailSlot.textContent = user.email || "Utente autenticato";
    }
});
