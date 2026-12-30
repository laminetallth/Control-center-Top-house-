import { auth, onAuthStateChanged, signInWithEmailAndPassword } from "./firebase-config.js";

const form = document.getElementById("loginForm");
const emailInput = document.getElementById("email");
const passwordInput = document.getElementById("password");
const errorBox = document.getElementById("loginError");
const submitButton = document.getElementById("loginButton");

// Dopo l'accesso torna alla pagina da cui si arrivava (non sempre alla dashboard).
function destinazione() {
    const next = new URLSearchParams(window.location.search).get("next") || "";
    return /^[a-z0-9-]+\.html(\?[^#]*)?(#[\w-]*)?$/i.test(next) && !next.startsWith("login") ? next : "index.html";
}

function showError(message) {
    errorBox.textContent = message;
    errorBox.classList.add("show");
}

let accessoManuale = false;
onAuthStateChanged(auth, (user) => {
    if (user && !accessoManuale) {
        window.location.replace(destinazione());
    }
});

form.addEventListener("submit", async (event) => {
    event.preventDefault();
    errorBox.classList.remove("show");
    submitButton.disabled = true;
    submitButton.textContent = "Accesso in corso...";
    accessoManuale = true;

    try {
        await signInWithEmailAndPassword(auth, emailInput.value.trim(), passwordInput.value);
        window.location.replace(destinazione());
    } catch (error) {
        accessoManuale = false;
        const codice = String(error?.code || "");
        showError(codice.includes("network") ? "Connessione assente o instabile: controlla la rete e riprova."
            : codice.includes("too-many-requests") ? "Troppi tentativi: attendi qualche minuto e riprova."
            : "Email o password non corretti. Controlla le credenziali e riprova.");
        submitButton.disabled = false;
        submitButton.textContent = "Accedi";
    }
});
