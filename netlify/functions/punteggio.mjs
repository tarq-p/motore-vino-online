// Punteggio e abbinamento dei locali: girano solo qui sul server, la pagina riceve i risultati.
// POST /api/punteggio  { ctx:{...cantina}, locali:[...], dettaglio:[id,...] }
// Risposta: { r:{ id:[lead, classe, wineIdx, compatibili(idx[])] }, d:{ id:{...analisi completa e frase} } }

import CANTINE from "../lib/cantine.mjs";

const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const STYLES = {
  bollicine: { label: "Bollicine / spumante", desc: "uno spumante fresco" },
  bianco_fresco: { label: "Bianco fresco", desc: "un bianco fresco e sapido" },
  bianco_strutt: { label: "Bianco strutturato", desc: "un bianco di corpo" },
  rosato: { label: "Rosato", desc: "un rosato fresco" },
  rosso_leggero: { label: "Rosso giovane o leggero", desc: "un rosso morbido e facile da bere" },
  rosso_strutt: { label: "Rosso strutturato", desc: "un rosso strutturato" },
  dolce: { label: "Dolce o passito", desc: "un vino dolce" },
};
const ALL_STYLES = Object.keys(STYLES);
const CATS = [
  { re: /sushi|japanese|giappon|poke|poké/i, label: "cucina giapponese", con: "il sushi", prefs: ["bollicine", "bianco_fresco", "rosato"] },
  { re: /seafood|fish|pesce|crudo|marin|ittic|frutti di mare|\bmare\b/i, label: "pesce", con: "il pesce", prefs: ["bianco_fresco", "bollicine", "rosato", "bianco_strutt"] },
  { re: /steak|bbq|barbecue|grill|braceria|brace|carne|macelleria|burger|griglia|arrost/i, label: "carne", con: "la carne alla brace", prefs: ["rosso_strutt", "rosso_leggero"] },
  { re: /pizz/i, label: "pizza", con: "la pizza", prefs: ["rosso_leggero", "bollicine", "rosato"] },
  { re: /pastic|dolc|dessert|cioccol|gelat/i, label: "dolci", con: "i dolci", prefs: ["dolce", "bollicine"] },
  { re: /regional|trattoria|osteria|tradizion|italian|taverna|masseria|agriturismo|agritourism|mediterr/i, label: "cucina tradizionale", con: "la cucina tradizionale", prefs: ["rosso_strutt", "rosso_leggero", "bianco_strutt", "bianco_fresco"] },
  { re: /wine|enoteca|vineria|aperitiv|\bbar\b|cocktail|bistr/i, label: "aperitivo", con: "l'aperitivo", prefs: ["bollicine", "bianco_fresco", "rosato", "rosso_leggero"] },
  { re: /kebab|fast.?food|chinese|cinese|indian|thai|mexican|panific|caff|coffee|takeaway/i, label: "cucina poco adatta", con: "", prefs: [] },
];
const CAT_ENOTECA = { k: "enoteca", label: "selezione di vini", prefs: ALL_STYLES, fixed: 3 };
const CAT_DIST = { k: "distributore", label: "distribuzione", prefs: ALL_STYLES, fixed: 2 };
const CAT_ECOM = { k: "ecommerce", label: "vendita online", prefs: ALL_STYLES, fixed: 2 };
const CAT_IMPORT = { k: "importatore", label: "importazione", prefs: ALL_STYLES, fixed: 2 };
const CAT_LINEA = { k: "linea", label: "carta e banqueting", prefs: ALL_STYLES, fixed: 1 };
const CAT_BOTTEGA = { k: "bottega", label: "prodotti del territorio", prefs: ALL_STYLES, fixed: 2 };
const CAT_APERI = CATS.find((c) => c.label === "aperitivo");
const CAT_GENERIC = { label: "cucina generica", con: "la vostra cucina", prefs: ["rosso_leggero", "bianco_fresco", "rosato", "rosso_strutt", "bollicine", "bianco_strutt"], fixed: 1 };

function catOf(l) {
  if (l.type === "enoteca") return CAT_ENOTECA;
  if (l.type === "distributore") return CAT_DIST;
  if (l.type === "ecommerce") return CAT_ECOM;
  if (l.type === "importatore") return CAT_IMPORT;
  if (l.type === "bottega") return CAT_BOTTEGA;
  if (l.type === "hotel" || l.type === "catering" || l.type === "regali") return CAT_LINEA;
  const txt = (l.ptxt != null ? l.ptxt : (l.cucina || "") + " " + l.nome).replace(/_/g, " ");
  return CATS.find((c) => c.re.test(txt)) || (l.type === "winebar" ? CAT_APERI : CAT_GENERIC);
}

// ---- abbinamenti scritti dal produttore (scheda tecnica): valgono più delle regole generali
// ogni voce: parole da cercare nel testo della scheda, e frase da usare nel messaggio
const ABB = {
  crudi: { re: /\bcrud[io]\b|tartare|sushi|ostrich/, frase: "i crudi di mare" },
  pesce: { re: /pesce|\bmare\b|frutti di mare|calamar|crostace|molluschi|gamber|frittur/, frase: "il pesce" },
  carne_rossa: { re: /carn[ei] ross|brasat|arrost|selvaggin|bistecc|grigliat|brace|stracott|rag[uù]/, frase: "brasati e carni rosse" },
  carne_bianca: { re: /carn[ei] bianc|pollo|tacchino|coniglio/, frase: "le carni bianche" },
  formaggi: { re: /formagg|latticin|mozzarell|burrat/, frase: "i formaggi" },
  salumi: { re: /salum|affettat|prosciutt/, frase: "i salumi" },
  aperitivo: { re: /aperitiv/, frase: "l'aperitivo" },
  pizza: { re: /pizz/, frase: "la pizza" },
  dolci: { re: /dolc|dessert|pasticce|biscott/, frase: "i dolci" },
};
// per ogni cucina, quali abbinamenti del produttore la soddisfano (in ordine di forza)
const CUCINA_ABB = { "cucina giapponese": ["crudi", "pesce"], pesce: ["pesce", "crudi"], carne: ["carne_rossa"], pizza: ["pizza"], dolci: ["dolci"],
  "cucina tradizionale": ["carne_rossa", "formaggi", "salumi", "carne_bianca"], aperitivo: ["aperitivo", "salumi", "formaggi", "crudi"],
  "prodotti del territorio": ["formaggi", "salumi"], "bar e ristoro per gli ospiti": ["aperitivo", "pesce", "crudi"] };
const abbDi = (w) => { const t = norm(w.abb || ""); return Object.keys(ABB).filter((k) => ABB[k].re.test(t)); };
function abbProduttore(cat, wines) {
  const chiavi = CUCINA_ABB[cat.label]; if (!chiavi) return null;
  // tutti i vini che la scheda abbina a questa cucina; a parità, lo stile preferito per quella cucina
  const cand = [];
  wines.forEach((w, wi) => { const a = abbDi(w); chiavi.forEach((k, ki) => { if (a.includes(k)) cand.push({ wi, k, ki, si: (cat.prefs.indexOf(w.style) + 1 || 99) }); }); });
  if (!cand.length) return null;
  cand.sort((x, y) => x.si - y.si || x.ki - y.ki || x.wi - y.wi);
  return cand[0];
}

function pairFor(l, C) {
  const cat = catOf(l), wines = C.wines;
  if (!cat.prefs.length) return { fit: 0, w: -1, why: cat.label };
  if (!wines.length) return { fit: 1, w: -1, why: cat.label };
  const pp = abbProduttore(cat, wines);
  if (pp) {
    const w = wines[pp.wi], wn = w.name + (w.uva && !norm(w.name).includes(norm(w.uva)) ? " (" + w.uva + ")" : "");
    return { fit: 3, w: pp.wi, why: cat.label, prod: true, pitch: `Il nostro ${wn} è ${STYLES[w.style].desc}, ideale con ${ABB[pp.k].frase}.` };
  }
  for (let i = 0; i < cat.prefs.length; i++) {
    const wi = wines.findIndex((w) => w.style === cat.prefs[i]);
    if (wi < 0) continue;
    const w = wines[wi];
    const fit = cat.fixed != null ? cat.fixed : Math.max(1, 3 - i);
    const d = STYLES[w.style].desc;
    const wn = w.name + (w.uva && !norm(w.name).includes(norm(w.uva)) ? " (" + w.uva + ")" : "");
    let pitch;
    if (cat.k === "enoteca") pitch = `Il nostro ${wn} è ${d}${C.territorio ? " di " + C.territorio : ""}: un vino che racconta il territorio ai vostri clienti.`;
    else if (cat.k === "ecommerce") pitch = `Il nostro ${wn} è ${d}${C.territorio ? " di " + C.territorio : ""}, prodotto in quantità limitate: un vino che i vostri clienti online non trovano dappertutto.`;
    else if (cat.k === "importatore") pitch = `Il nostro ${wn} è ${d}${C.territorio ? " di " + C.territorio : ""}: un vino italiano di nicchia per il vostro portafoglio.`;
    else if (cat.k === "distributore") pitch = wines.length > 1 ? `Abbiamo una linea di ${wines.length} vini, a partire dal nostro ${w.name}, pronta per la vostra rete di locali.` : `Il nostro ${w.name} è ${d}, pronto per la vostra rete di locali.`;
    else if (cat.k === "bottega") pitch = `Il nostro ${wn} è ${d}${C.territorio ? " di " + C.territorio : ""}: sta bene sullo scaffale accanto ai vostri prodotti tipici.`;
    else if (cat.k === "linea") pitch = wines.length > 1 ? `Abbiamo una linea di ${wines.length} vini adatta alla vostra carta e ai banqueting, a partire dal nostro ${w.name}.` : `Il nostro ${w.name} è ${d}, adatto alla vostra carta e ai banqueting.`;
    else pitch = `Il nostro ${wn} è ${d} che si abbina bene con ${cat.con}.`;
    return { fit, w: wi, why: cat.label, pitch };
  }
  return { fit: 0, w: -1, why: cat.label + ": nessuno dei tuoi vini è adatto" };
}

// ---- produttori di vino finiti tra i locali: non sono clienti, sono concorrenti
// forte = quasi certo, dubbio = da verificare. Cantine sociali, cooperative e consorzi restano clienti (vendono anche vini di altri).
const RE_SOCIALE = /\b(sociale|sociali|cooperativa|coop|consorzio|produttori|enoteca regionale)\b/;
const RE_NEGOZIO = /\b(enoteca|enoteche|vineria|bottega|wine shop|wineshop|shop|store|rivendita|emporio|ingrosso|vini sfusi|vino sfuso|dispensa|bottiglieria|liquori|bevande)\b/;
const RE_PROD_FORTE = /\b(tenuta|tenute|azienda agricola|az agr|az agricola|societa agricola|soc agricola|soc agr|agricola|agricole|vitivinicol[ao]|viticoltor[ei]|vinicola|vignaiol[oi]|vignet[oi]|winery|poder[ei]|fattoria|fattorie|cascina|masseria|feudo|feudi)\b/;
const RE_CANTINE = /\bcantine\b/, RE_LE_CANTINE = /\b(le|delle|alle) cantine\b|\bcantine (di|del|della|delle|dei|degli|d|italiane)\b/;
const RE_CANTINA = /\bcantina\b/, RE_LA_CANTINA = /\b(la|alla|della|nuova|antica|vecchia|in|di) cantina\b|\bcantina (di|del|della|delle|dei|degli|d|dello)\b/;
const RE_PROD_LOCALE = /\b(azienda agricola|az agr|az agricola|societa agricola|soc agricola|soc agr|vitivinicol[ao]|viticoltor[ei]|vinicola|vignaiol[oi]|vignet[oi]|winery)\b/;   // per ristoranti, bar e hotel: solo i nomi che non lasciano dubbi
const RE_VIGNA = /\bvign[ae]\b/;
const nomeKey = (s) => norm(s).replace(/[^a-z0-9]+/g, " ").trim();
function produttore(l, C) {
  if (l.ve && l.ve.cliente === "si") return null;                       // l'hai confermato tu: e' un cliente
  const n = nomeKey(l.nome), rivende = l.type === "enoteca" || l.type === "distributore" || l.type === "ecommerce" || l.type === "importatore";
  if (C.host && l.host && l.host === C.host) return { liv: "mia", motivo: "ha il sito della tua cantina" };
  if (C.cantina && n && n === C.cantina) return { liv: "mia", motivo: "ha il nome della tua cantina" };
  if (RE_SOCIALE.test(n)) return null;
  const sito = !!(l.host && CANTINE.has(l.host));
  const letto = !!(l.li && l.li.vivo && l.li.prod >= 2);
  if (l.type === "bottega") {   // una bottega con nome o sito da cantina e' quasi sempre lo spaccio di un produttore
    if (sito) return { liv: "prod", motivo: "il suo sito è quello di una cantina: è lo spaccio di un produttore" };
    if (letto) return { liv: "prod", motivo: "il suo sito parla dei propri vigneti e della propria produzione" };
    if (RE_PROD_LOCALE.test(n) || (RE_CANTINE.test(n) && !RE_LE_CANTINE.test(n))) return { liv: "prod", motivo: "dal nome è un produttore di vino, non una bottega" };
    return null;
  }
  if (!rivende) {      // ristoranti, hotel, agriturismi: restano in elenco, ma producono il loro vino
    if (sito) return { liv: "proprio", motivo: "il suo sito è quello di una cantina: probabilmente serve il proprio vino" };
    if (letto) return { liv: "proprio", motivo: "il suo sito parla dei propri vigneti: probabilmente serve il proprio vino" };
    if (RE_PROD_LOCALE.test(n) || (RE_CANTINE.test(n) && !RE_LE_CANTINE.test(n))) return { liv: "proprio", motivo: "dal nome sembra un produttore di vino: probabilmente propone il proprio" };
    return null;
  }
  const negozio = RE_NEGOZIO.test(n);
  if (sito) return negozio ? { liv: "dubbio", motivo: "ha il sito di una cantina: può essere il punto vendita di un produttore" } : { liv: "prod", motivo: "il suo sito è quello di una cantina" };
  if (letto) return { liv: "prod", motivo: "il suo sito parla dei propri vigneti e della propria produzione" };
  const forte = RE_PROD_FORTE.test(n) || (RE_CANTINE.test(n) && !RE_LE_CANTINE.test(n));
  if (forte) return negozio ? { liv: "dubbio", motivo: "dal nome può essere il punto vendita di un produttore" } : { liv: "prod", motivo: "dal nome è un produttore di vino, non un negozio" };
  if ((RE_CANTINA.test(n) && !RE_LA_CANTINA.test(n) && !negozio) || (RE_VIGNA.test(n) && !negozio)) return { liv: "dubbio", motivo: "dal nome potrebbe essere un produttore di vino" };
  return null;
}

// catene: restano in elenco, ma segnalate (di solito il vino lo sceglie la sede centrale)
const RE_CATENA = /\b(mc ?donald s?|burger king|kfc|old wild west|roadhouse|la piadineria|autogrill|rossopomodoro|signorvino|eataly|starbucks|poke house|alice pizza|domino s|spontini|fratelli la bufala|america graffiti|wiener haus|pizzikotto|calavera|doppio malto|lowengrube|panino giusto|chef express|my ?chef|subway|five guys|temakinho|sushiko|zushi|ibis|novotel|mercure|hilton|best western|marriott|sheraton|holiday inn|una hotels?|starhotels|nh hotels?|nh collection|b b hotels?|ac hotel|iqos)\b/;
function catena(l) { return RE_CATENA.test(nomeKey(l.nome)) || (l.sedi || 1) >= 3; }

const LS_W = { A: 0.2, B: 0.3, C: 0.15, D: 0.25, E: 0.1 };
// D tarato su 353 clienti veri di 54 piccole cantine italiane contro 2.824 locali a caso nelle stesse zone (novembre 2026).
// Coefficienti di una regressione logistica; su cantine escluse dal calcolo l'indice di separazione sale da 0,65 a 0,73.
const CAL = { base: -1.478, tipo: { enoteca: 0, winebar: -0.974, ristorante: -1.242, hotel: -1.743, catering: -0.665, regali: -1.2, distributore: -0.34, bottega: -0.8, ecommerce: -0.34, importatore: -0.34 },   // bottega, e-commerce e importatori esteri: stime, non ci sono nel campione di taratura
  nomeVino: 1.994, ital: 0.559, pesce: -0.175, carne: -0.911, basso: -0.464, fine: 0.574, bnb: -0.646, email: 0.169, web: 0.35, social: 0.086, tel: 0.029, ref: -2.538, scala: 18 };
const SITO_W = { letto: -0.22, vino3: 0.21, vino10: 1.32, sommelier: 0.86, degust: 0.39, naturali: 0.17, uve2: 0.14, ig: 0.51 };
const RE_NOME_VINO = /\b(vin[oi]|vineria|enoteca|enoteche|wine|winebar|cantina|cantine|calice|calici|bottiglieria|divino|bacco|uva|vigna|sommelier)\b/;
const RC = { ital: /italian|regional|trattoria|osteria|tuscan|sicilian|neapolitan|roman|venetian|piedmont|apulian|sardinian|emilian|ligurian|mediterranean|taverna/,
  pesce: /seafood|fish|sushi|japanese/, carne: /steak|bbq|barbecue|grill|burger|meat/,
  basso: /pizza|fast food|kebab|sandwich|food court|takeaway|chinese|indian|thai|mexican|diner|cafe|coffee|bakery|ice cream|sports bar|\bpub\b|beer/,
  fine: /fine dining|french|gastropub|bistro|wine bar|cocktail/, bnb: /bed and breakfast|hostel|guest house|\binn\b|lodging|farm stay|agriturismo|agritourism/ };
const TIERV = { economica: 0, media: 1, alta: 2 };
const TIER_ALTO = /wine bar|seafood|steak|fine dining|resort|sushi|japanese|french|bistro|gastropub/i;
const TIER_BASSO = /pizza|fast food|burger|kebab|\bpub\b|sports bar|bed and breakfast|hostel|guest house|sandwich|diner|food court|\bbar\b/i;
const tierLocale = (l) => { const t = l.cucina || ""; if (l.type === "enoteca") return 2; if (TIER_ALTO.test(t)) return 2; if (TIER_BASSO.test(t)) return 0; return 1; };
const lsClasse = (n) => (n >= 80 ? "hi" : n >= 60 ? "mid" : n >= 40 ? "val" : "low");

function prezzoCantina(C) {
  const p = C.wines.map((w) => +w.prezzo).filter((x) => x > 0).sort((a, b) => a - b);
  if (p.length) return { v: p[Math.floor(p.length / 2)], locali: true };
  return C.prezzoPubblico > 0 ? { v: C.prezzoPubblico, locali: false } : null;
}

function leadScore(l, C) {
  const li = l.li || null, ve = l.ve || {};
  const cat = catOf(l), wines = C.wines, ind = {}, q = { A: 0, B: 0, C: 0, D: 0, E: 0 }, perche = [], manca = [], crit = [], compat = [];
  // A · compatibilità gastronomica
  if (!wines.length) { ind.A = null; manca.push("i tuoi vini (aggiungili al punto 1)"); }
  else if (!cat.prefs.length) { ind.A = 5; q.A = 0.6; crit.push("cucina poco adatta al vino" + (l.cucina ? " (" + l.cucina + ")" : "")); }
  else {
    cat.prefs.forEach((st, i) => wines.forEach((w, wi) => { if (w.style === st) compat.push({ w, wi, i }); }));
    const specifica = CATS.includes(cat), pp = abbProduttore(cat, wines);
    if (pp) {   // il produttore stesso consiglia questo vino per questa cucina: davanti a tutto
      compat.splice(0, compat.length, { w: wines[pp.wi], wi: pp.wi, i: 0 }, ...compat.filter((c) => c.wi !== pp.wi));
      ind.A = 100; q.A = 0.8; perche.push((cat.k === "bottega" ? "vende " + ABB[pp.k].frase.replace(/^i /, "") : "cucina «" + cat.label + "»") + ": la scheda tecnica del " + wines[pp.wi].name + " lo consiglia con " + ABB[pp.k].frase);
    }
    else if (!compat.length) { ind.A = 15; q.A = specifica ? 0.6 : 0.3; crit.push("nessuno dei tuoi vini è nello stile adatto (" + cat.label + ")"); }
    else if (cat.k === "bottega") { ind.A = 65; q.A = 0.3; perche.push("vende prodotti tipici: un vino del territorio completa l'assortimento"); }
    else if (cat.k === "enoteca") { ind.A = 70; q.A = 0.3; perche.push("vende vino: ogni stile del tuo catalogo può entrare in assortimento"); }
    else if (!specifica) { ind.A = 50; q.A = 0.3; manca.push("il tipo di cucina (categoria generica)"); }
    else { ind.A = [100, 82, 66, 52][compat[0].i] || 45; q.A = 0.6; perche.push("cucina «" + cat.label + "»: si abbina a " + compat[0].w.name + " (" + STYLES[compat[0].w.style].label.toLowerCase() + ")"); }
  }
  manca.push("menu e piatti del locale");
  // B · carta dei vini
  ind.B = null;
  if (ve.carta || ve.regione) {
    let b = ve.carta === "no" ? 15 : 60; q.B = 1;
    if (ve.carta === "no") crit.push("non ha una carta dei vini (verificato da te)");
    else perche.push("ha una carta dei vini (verificato da te)");
    if (ve.carta !== "no" && ve.regione === "si") { b += 25; perche.push("tratta già vini della tua regione (verificato da te)"); }
    if (ve.carta !== "no" && ve.regione === "no") { b += 10; perche.push("nessun vino della tua regione in carta: c'è spazio per una novità (verificato da te)"); }
    ind.B = b;
  } else if (li && li.vivo && li.vino >= 3) {
    let b = 55; q.B = 0.5; perche.push("il suo sito parla di vino" + (li.carta ? " e cita la carta dei vini" : ""));
    const mie = new Set(C.uve.map(norm));
    const comuni = (li.uve || []).filter((u) => mie.has(norm(u)) || wines.some((w) => norm(w.name).includes(u)));
    if (comuni.length) { b += 20; perche.push("il sito nomina vitigni che produci anche tu: " + comuni.slice(0, 3).join(", ")); }
    if (C.regione && (li.regioni || []).includes(C.regione)) { b += 15; perche.push("il sito nomina vini della tua regione"); }
    ind.B = Math.min(95, b);
  } else manca.push("carta dei vini del locale: verifica tu con due clic qui sotto" + (l.web && !li ? ", oppure prova a leggere il suo sito" : ""));
  if (li && li.vivo === false) crit.push("il sito indicato non risponde: il locale potrebbe essere chiuso o poco attivo");
  // C · posizionamento
  const baseC = { enoteca: 85, winebar: 75, ristorante: 65, hotel: 55, catering: 60, distributore: 60, regali: 40, bottega: 70, ecommerce: 70, importatore: 65 }[l.type] || 50;
  const pcc = prezzoCantina(C), pv = compat[0] && +compat[0].w.prezzo;
  const pc = pv > 0 ? { v: pv, locali: true, vino: compat[0].w.name } : pcc;
  if (pc != null) {
    const tl = ve.fascia in TIERV ? TIERV[ve.fascia] : tierLocale(l);
    const tc = pc.locali ? (pc.v >= 10 ? 2 : pc.v > 5 ? 1 : 0) : (pc.v >= 18 ? 2 : pc.v > 9 ? 1 : 0), d = Math.abs(tc - tl);
    const etich = pc.vino ? "il " + pc.vino + " costa " + pc.v + " € ai locali" : (pc.locali ? "prezzo mediano ai locali " : "prezzo mediano al pubblico ") + Math.round(pc.v) + " €";
    ind.C = Math.round(0.6 * [90, 60, 30][d] + 0.4 * baseC); q.C = ve.fascia in TIERV ? 1 : 0.5;
    if (d === 0) perche.push("tipo di locale coerente con la fascia dei tuoi vini (" + etich + ")");
    if (d === 2) crit.push("tipo di locale lontano dalla fascia dei tuoi vini (" + etich + ")");
  } else { ind.C = baseC; q.C = 0.25; manca.push("i prezzi dei tuoi vini (scrivili accanto a ogni vino)"); }
  if (!(ve.fascia in TIERV)) manca.push("fascia di prezzo reale del locale (stimata dal tipo: puoi indicarla tu)");
  // D · potenziale di acquisto
  // quanto somiglia ai locali che comprano davvero dalle piccole cantine
  const cu = String(l.cucina || "").toLowerCase(), nv = RE_NOME_VINO.test(nomeKey(l.nome));
  const g = Object.fromEntries(Object.entries(RC).map(([k, re]) => [k, re.test(cu)]));
  let lg = CAL.base + (CAL.tipo[l.type] ?? CAL.tipo.ristorante) + (nv ? CAL.nomeVino : 0)
    + Object.keys(RC).reduce((a, k) => a + (g[k] ? CAL[k] : 0), 0)
    + (l.email ? CAL.email : 0) + (l.web ? CAL.web : 0) + (l.soc ? CAL.social : 0) + (l.phone ? CAL.tel : 0);
  // segnali dal sito del locale (letto in automatico per i primi della ricerca): pesi misurati su 179 clienti veri
  // e 642 locali a caso con il sito leggibile; su cantine escluse la separazione sale da 0,75 a 0,78 (novembre 2026)
  if (li && li.vivo && li.vinoN != null) {
    const sv = SITO_W.letto + (li.vinoN >= 3 ? SITO_W.vino3 : 0) + (li.vinoN >= 10 ? SITO_W.vino10 : 0) + (li.sommelier > 0 ? SITO_W.sommelier : 0)
      + (li.degust > 0 ? SITO_W.degust : 0) + (li.naturali > 0 ? SITO_W.naturali : 0) + ((li.uve || []).length >= 2 ? SITO_W.uve2 : 0) + (li.ig ? SITO_W.ig : 0);
    lg += sv;
    const vist = [];
    if (li.vinoN >= 10) vist.push("parla molto di vino"); else if (li.vinoN >= 3) vist.push("parla di vino");
    if (li.sommelier > 0) vist.push("cita sommelier o associazioni del vino");
    if (li.degust > 0) vist.push("organizza degustazioni");
    if (li.naturali > 0) vist.push("cita vini naturali o biologici");
    if ((li.uve || []).length >= 2) vist.push("nomina " + li.uve.length + " vitigni");
    if (vist.length) perche.push("il suo sito " + vist.join(", ") + ": tra i clienti veri delle piccole cantine sono segnali frequenti");
    else crit.push("il suo sito non parla di vino");
  }
  if (l.type === "importatore" && l.vi === "SI") { lg += 1.5; perche.push("sito controllato: compra da produttori e tratta vino italiano"); }
  else if (l.type === "importatore" && l.vi === "FORSE") { lg += 0.3; perche.push("sito controllato: adatto con qualche dubbio"); }
  if (l.type === "importatore" && /italian/i.test(l.cucina || "")) { lg += 0.8; perche.push("il suo sito parla di vino italiano: ha già clienti per un vino come il tuo"); }
  let dv = Math.round(50 + CAL.scala * (lg - CAL.ref));
  if (nv && l.type !== "enoteca") perche.push("il nome parla di vino: tra i clienti veri delle piccole cantine è il segnale più forte");
  if (g.ital) perche.push("cucina italiana o regionale: compra dalle piccole cantine più della media");
  if (l.type === "distributore") perche.push("rivende a più locali: un solo accordo può valere molte bottiglie");
  if (l.type === "importatore") perche.push("importatore all'estero: un solo accordo apre un mercato intero. Il punteggio è una stima, non tarata su importatori veri");
  if (l.type === "ecommerce") perche.push("vende vino online in tutta Italia: la distanza dalla tua sede non conta, si spediscono i campioni");
  if (l.type === "hotel") crit.push("gli hotel comprano dalle piccole cantine circa un terzo dei ristoranti");
  if (g.carne || g.basso) crit.push("tipo di cucina che compra dalle piccole cantine meno della media");
  if ((l.sedi || 1) === 2) { dv += 5; perche.push("ha 2 sedi nella zona cercata"); }
  if (li && li.vivo === false) dv -= 10;
  // importatori: il punteggio non e' tarato, quindi conta la verifica a mano del sito: solo i SI arrivano in cima
  if (l.type === "importatore") dv = l.vi === "SI" ? dv + 10 : Math.min(dv, l.vi === "FORSE" ? 88 : 78);
  ind.D = Math.max(5, Math.min(100, dv)); q.D = 0.6; manca.push("numero di coperti e volumi di vino");
  // E · vicinanza
  if (l.kmSede == null) { ind.E = null; manca.push("la sede della tua cantina (scrivi dove si trova, punto 1)"); }
  else {
    const k = l.kmSede; ind.E = k <= 10 ? 100 : k <= 30 ? 85 : k <= 60 ? 70 : k <= 150 ? 45 : k <= 400 ? 25 : 10; q.E = 1;
    if (k <= 30) perche.push("vicino alla tua sede (" + k + " km): puoi passare di persona");
    if (k > 150) crit.push("lontano dalla tua sede (" + k + " km): servono spedizione e contatto a distanza");
  }
  if (!(l.phone || l.email)) crit.push("nessun telefono o email in elenco");
  const pesata = (ks) => { let n = 0, dn = 0; ks.forEach((k) => { if (ind[k] != null) { n += LS_W[k] * ind[k]; dn += LS_W[k]; } }); return dn ? Math.round(n / dn) : null; };
  let lead = pesata(["A", "B", "C", "D", "E"]); const fit = pesata(["A", "B", "C"]);
  if (ind.A != null && ind.A <= 15 && lead > 39) { lead = 39; crit.push("punteggio limitato a 39: nessun vino del catalogo è adatto a questo locale"); }
  // soglia per Alta priorità e primi 20: niente produttori, niente casi dubbi, niente siti morti
  const pr = produttore(l, C); let stato = 0;
  if (pr && (pr.liv === "prod" || pr.liv === "mia")) { stato = 1; if (lead > 39) lead = 39; crit.unshift(pr.liv === "mia" ? "è la tua cantina" : "probabile produttore di vino: " + pr.motivo); }
  else if (pr && pr.liv === "dubbio") { stato = 2; if (lead > 79) lead = 79; crit.unshift(pr.motivo + ": verifica prima di contattarlo"); }
  else if (pr && pr.liv === "proprio") { stato = 2; if (lead != null) lead = Math.min(79, Math.max(0, lead - 12)); crit.unshift(pr.motivo); }
  if (li && li.vivo === false) { stato = stato || 2; if (lead > 79) lead = 79; }
  const cat3 = catena(l); if (cat3) crit.push("fa parte di una catena: di solito il vino lo sceglie la sede centrale, non il singolo locale");
  const conf = Math.round(100 * Object.keys(LS_W).reduce((a, k) => a + LS_W[k] * (ind[k] != null ? q[k] : 0), 0));
  const comp = [...new Set(compat.map((c) => c.wi))].slice(0, 3);
  return { lead: lead ?? 0, fit, conf, confLabel: conf >= 70 ? "alta" : conf >= 45 ? "media" : "bassa", classe: lsClasse(lead ?? 0),
    ind, perche, manca, crit, comp, primo: compat[0] ? compat[0].wi : -1, stato, prod: pr, catena: cat3 };
}

// ---- input: solo i campi attesi, lunghezze limitate
const S = (x, n = 120) => String(x == null ? "" : x).slice(0, n);
const N = (x) => (Number.isFinite(+x) && x !== null && x !== "" ? +x : null);
const TIPI = new Set(["enoteca", "winebar", "ristorante", "hotel", "catering", "regali", "distributore", "bottega", "ecommerce", "importatore"]);
const hostDi = (h) => S(h, 80).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[\/:?#]/)[0];
function pulisciCtx(c = {}) {
  const wines = (Array.isArray(c.wines) ? c.wines : []).slice(0, 40)
    .map((w) => ({ name: S(w && w.name, 80).trim(), style: STYLES[w && w.style] ? w.style : "rosso_strutt", uva: S(w && w.uva, 40).trim(), prezzo: N(w && w.prezzo), abb: S(w && w.abb, 300) }))
    .filter((w) => w.name);
  return { wines, territorio: S(c.territorio, 80).trim(), regione: norm(S(c.regione, 40)), uve: (Array.isArray(c.uve) ? c.uve : []).slice(0, 40).map((u) => S(u, 40)),
    prezzoPubblico: N(c.prezzoPubblico),
    host: hostDi(c.host), cantina: nomeKey(S(c.cantina, 80)) };
}
function pulisciLocale(l = {}) {
  let li = l.li && typeof l.li === "object" ? { vivo: l.li.vivo === false ? false : !!l.li.vivo, vino: N(l.li.vino) || 0, carta: !!l.li.carta,
    prod: N(l.li.prod) || 0, vinoN: l.li.vinoN == null ? null : N(l.li.vinoN) || 0, sommelier: N(l.li.sommelier) || 0, degust: N(l.li.degust) || 0,
    naturali: N(l.li.naturali) || 0, ig: !!l.li.ig, uve: (l.li.uve || []).slice(0, 12).map((x) => S(x, 40)), regioni: (l.li.regioni || []).slice(0, 8).map((x) => S(x, 30)) } : null;
  if (l.type === "importatore") li = null;      // sito in olandese o tedesco: i segnali sono tarati su siti italiani
  const ve = l.ve && typeof l.ve === "object" ? { carta: S(l.ve.carta, 4), regione: S(l.ve.regione, 4), fascia: S(l.ve.fascia, 12), cliente: S(l.ve.cliente, 4) } : {};
  return { id: S(l.id, 40), type: TIPI.has(l.type) ? l.type : "ristorante", nome: S(l.nome), cucina: S(l.cucina, 80), ptxt: l.ptxt == null ? null : S(l.ptxt, 200),
    web: !!l.web, soc: !!l.soc, host: hostDi(l.host), phone: !!l.phone, email: !!l.email, sedi: Math.min(99, N(l.sedi) || 1), kmSede: N(l.kmSede), vi: l.vi === "SI" || l.vi === "FORSE" ? l.vi : "", li, ve };
}

export function calcola(body = {}) {
  const C = pulisciCtx(body.ctx);
  const locali = (Array.isArray(body.locali) ? body.locali : []).slice(0, 8000).map(pulisciLocale);
  const det = new Set((Array.isArray(body.dettaglio) ? body.dettaglio : []).slice(0, 500).map((x) => S(x, 40)));
  const r = {}, d = {};
  for (const l of locali) {
    const ls = leadScore(l, C), p = pairFor(l, C);
    r[l.id] = [ls.lead, ls.classe, p.w, ls.comp, ls.stato, ls.prod ? ls.prod.liv : "", ls.catena ? 1 : 0];
    if (det.has(l.id)) d[l.id] = { ...ls, pw: p.w, why: p.why, pitch: p.pitch || "", pesi: LS_W };
  }
  return { r, d };
}

const ORIGINI = /^(https:\/\/([a-z0-9-]+--)?(motore-clienti-vino|vendiltuovino)\.netlify\.app|https:\/\/(www\.)?vendiltuovino\.it|http:\/\/(127\.0\.0\.1|localhost)(:\d+)?|null)$/;
const recenti = new Map();
export default async (req, context) => {
  const origin = req.headers.get("origin") || "";
  const cors = ORIGINI.test(origin) ? { "access-control-allow-origin": origin, vary: "origin", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" } : {};
  const json = (code, obj) => new Response(JSON.stringify(obj), { status: code, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json(405, { errore: "usa POST" });
  if (origin && !ORIGINI.test(origin)) return json(403, { errore: "origine non ammessa" });
  // limite semplice: 40 richieste ogni 20 secondi per indirizzo
  const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "x", ora = Date.now();
  const st = (recenti.get(ip) || []).filter((t) => ora - t < 20000); st.push(ora); recenti.set(ip, st);
  if (st.length > 40) return json(429, { errore: "Troppe richieste: attendi qualche secondo." });
  let body;
  try { const t = await req.text(); if (t.length > 3_000_000) return json(413, { errore: "richiesta troppo grande" }); body = JSON.parse(t); } catch { return json(400, { errore: "richiesta non valida" }); }
  return json(200, calcola(body));
};

export const config = { path: "/api/punteggio" };
