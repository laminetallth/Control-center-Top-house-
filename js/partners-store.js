// TOP HOUSE · anagrafica partner condivisa
// Un solo elenco e una sola regola per riconoscere i nomi: la usano Contratti, Partner e Scheda partner.
// (Prima ogni pagina aveva la sua copia: un contratto scritto "Greenworld" o "promup" finiva
//  sotto il partner giusto in Contratti ma spariva dalla pagina Partner.)
export const PARTNER_REGISTRATI = [
    {
        nome: "Greenword",
        categoria: "Luce / Gas",
        descrizione: "Partner multi-gestore per luce e gas",
        servizi: ["Luce", "Gas", "Luce + Gas"],
        logo: "assets/partners/logo-greenword.png"
    },
    {
        nome: "Onova",
        categoria: "Luce / Gas",
        descrizione: "Partner diretto energia",
        servizi: ["Luce", "Gas", "Luce + Gas"],
        logo: "assets/partners/logo-onova.png"
    },
    {
        nome: "S4",
        categoria: "Luce / Gas",
        descrizione: "Partner diretto energia",
        servizi: ["Luce", "Gas", "Luce + Gas"],
        logo: "assets/partners/logo-s4.png"
    },
    {
        nome: "Union",
        categoria: "Luce / Gas",
        descrizione: "Partner diretto energia",
        servizi: ["Luce", "Gas", "Luce + Gas"],
        logo: "assets/partners/logo-union.png"
    },
    {
        nome: "EKO",
        categoria: "Casa / Impianti",
        descrizione: "Partner servizi casa e impianti",
        servizi: ["Fotovoltaico", "Pompe di calore", "Climatizzatori"],
        logo: "assets/partners/logo-eko.png"
    },
    {
        nome: "WLD Impianti",
        categoria: "Allarmi / Sicurezza",
        descrizione: "Partner specializzato in sistemi di allarme e sicurezza",
        servizi: ["Allarmi"],
        logo: "assets/partners/logo-wldimpianti.png"
    },
    {
        nome: "New costruction",
        categoria: "Casa / Infissi",
        descrizione: "Partner specializzato in infissi",
        servizi: ["Infissi"],
        logo: "assets/partners/logo-newcostruction.png"
    },
    {
        nome: "Vita Group",
        categoria: "Acqua / Depuratori",
        descrizione: "Partner per depuratori acqua e servizi casa",
        servizi: ["Depuratori", "Acqua", "Casa"],
        logo: "assets/partners/logo-vitagroup.png"
    },
    {
        nome: "GMC",
        categoria: "Luce / Gas",
        descrizione: "Partner collegato a PLENITUDE",
        servizi: ["Luce", "Gas"],
        gestoriCollegati: ["PLENITUDE"],
        logo: ""
    },
    {
        nome: "PROM UP",
        categoria: "Multi-servizio",
        descrizione: "Partner collegato a servizi energia, internet, telefonia e TV",
        servizi: ["Luce", "Gas", "Internet", "Telefonia", "TV"],
        gestoriCollegati: ["A2A", "ENEL DIGITAL", "MAGIS", "SKY", "FASTWEB", "EDISON", "TIM", "WIND", "VODAFONE"],
        logo: ""
    }
];

export const PARTNER_NAMES = PARTNER_REGISTRATI.map((p) => p.nome);

const ALIAS = {
    "greenworld": "Greenword",
    "new construction": "New costruction",
    "wld": "WLD Impianti",
    "vita group": "Vita Group",
    "vitagroup": "Vita Group",
    "promup": "PROM UP",
    "prom up": "PROM UP",
    "prom-up": "PROM UP"
};

// Nome ufficiale del partner, qualunque sia il modo in cui è scritto nel contratto.
export function normalizzaPartner(nome) {
    const pulito = String(nome ?? "").trim();
    const chiave = pulito.toLowerCase().replace(/\s+/g, " ");
    if (ALIAS[chiave]) return ALIAS[chiave];
    return PARTNER_NAMES.find((p) => p.toLowerCase() === chiave) || pulito;
}

export function trovaPartner(nome) {
    const ufficiale = normalizzaPartner(nome);
    return PARTNER_REGISTRATI.find((p) => p.nome === ufficiale) || null;
}
