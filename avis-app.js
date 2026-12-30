const $ = (id) => document.getElementById(id);
const DUREE_MAX = 60; // secondes de vidéo
const TAILLE_MAX = 20 * 1024 * 1024; // 20 Mo, limite du récepteur Google

let note = 0;
let media = null;
let enregistreur = null;
let chrono = null;
let ouverture = false;  // caméra en train de s'ouvrir
let attente = null;     // délai avant d'enregistrer le texte
let texteEnvoye = "";

$("test").hidden = Boolean(CONFIG.recepteur);

function montrer(id) {
  for (const s of document.querySelectorAll("section")) s.hidden = s.id !== id;
  window.scrollTo(0, 0);
  $(id).querySelector("h1").focus({ preventScroll: true });
}

function aller(id) {
  history.pushState({ ecran: id }, "");
  montrer(id);
}

function majAccord() {
  const utile = Boolean(media || $("texte").value.trim());
  $("accord").hidden = !utile;
}

// Écran 1 : la note part dès le toucher.
for (const b of document.querySelectorAll(".visage")) {
  b.addEventListener("click", () => {
    note = Number(b.dataset.note);
    envoyer("note", { note });
    $("titre-mot").textContent = note === 1 ? "Vous méritiez mieux" : "Partagez-nous votre avis";
    $("pas-satisfait").hidden = note !== 1;
    $("ecran-mot").classList.toggle("decu", note === 1); // cache la vidéo et l'avis écrit
    envoyerTexte(); // retour en arrière puis « Super » : les motifs déjà partis sont retirés
    aller("ecran-mot");
  });
}

// Le bouton retour du téléphone revient en arrière, sans perdre le message.
$("retour").addEventListener("click", () => history.back());
window.addEventListener("popstate", () => {
  if ($("ecran-merci").hidden) {
    arreter();
    montrer(history.state?.ecran || "ecran-note");
  }
});

// Vidéo : un toucher pour commencer, un toucher pour finir. Envoi dès la fin.
function arreter() {
  if (enregistreur?.state === "recording") enregistreur.stop();
}

async function enregistrer({ contraintes, reglages, debut, temps, fini, echec }) {
  if (ouverture || enregistreur?.state === "recording") return arreter();
  ouverture = true;
  $("message").textContent = "";
  let flux;
  const couper = () => flux?.getTracks().forEach((p) => p.stop());
  try {
    flux = await navigator.mediaDevices.getUserMedia(contraintes);
    if ($("ecran-mot").hidden) return couper(); // le client est reparti pendant la demande
    const morceaux = [];
    const appareil = new MediaRecorder(flux, reglages);
    appareil.ondataavailable = (e) => morceaux.push(e.data);
    appareil.onstop = () => {
      clearInterval(chrono);
      couper();
      $("envoyer").disabled = false;
      fini(new Blob(morceaux, { type: appareil.mimeType || "video/webm" }));
      majAccord();
    };
    appareil.start();
    enregistreur = appareil;
    $("envoyer").disabled = true;
    debut(flux);
    let s = 0;
    const afficher = () => temps(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
    afficher();
    chrono = setInterval(() => {
      s++;
      afficher();
      if (s >= DUREE_MAX) arreter();
    }, 1000);
  } catch {
    couper();
    $("message").textContent = echec;
  } finally {
    ouverture = false;
  }
}

// Vidéo : filmer ici ou choisir dans la galerie. Envoi dès qu'elle existe.
function ouvrirOptions(ouvert) {
  $("options-video").hidden = !ouvert;
  $("video").setAttribute("aria-expanded", String(ouvert));
}

function garderVideo(blob) {
  if (blob.size > TAILLE_MAX) {
    $("message").textContent = "Vidéo trop lourde. Choisissez une vidéo plus courte.";
    return;
  }
  media = blob;
  envoyerFichier("media", media);
  const el = document.createElement("video");
  el.src = URL.createObjectURL(media);
  el.controls = el.playsInline = true;
  $("vignette").replaceChildren(el);
  $("media").hidden = false;
  $("video").hidden = true;
  ouvrirOptions(false);
  majAccord();
}

$("video").addEventListener("click", () => ouvrirOptions($("options-video").hidden));

// Image réduite : une minute pèse environ 7 Mo et part vite.
$("filmer").addEventListener("click", () => enregistrer({
  contraintes: { audio: true, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } } },
  reglages: { videoBitsPerSecond: 900000, audioBitsPerSecond: 64000 },
  debut: (flux) => {
    $("direct").srcObject = flux;
    $("camera").hidden = false;
    $("ecran-mot").classList.add("filme");
    window.scrollTo(0, 0);
  },
  temps: (t) => { $("stop").querySelector("b").textContent = `Arrêter la vidéo  ${t}`; },
  fini: (blob) => {
    $("direct").srcObject = null;
    $("camera").hidden = true;
    $("ecran-mot").classList.remove("filme");
    garderVideo(blob);
  },
  echec: "La caméra ne marche pas. Choisissez une vidéo dans votre galerie.",
}));
$("stop").addEventListener("click", arreter);

$("fichier").addEventListener("change", () => {
  const f = $("fichier").files[0];
  if (!f) return;
  $("message").textContent = "";
  if (f.type && !f.type.startsWith("video/")) $("message").textContent = "Choisissez une vidéo.";
  else garderVideo(f);
  $("fichier").value = "";
});

$("effacer-media").addEventListener("click", () => {
  media = null;
  envoyerFichier("media", null);
  $("vignette").replaceChildren();
  $("media").hidden = true;
  $("video").hidden = false;
  majAccord();
});

// Écrire : envoi dès que le client s'arrête ou quitte la case.
function envoyerTexte(rapide) {
  clearTimeout(attente);
  const texte = texteComplet();
  // Page quittée : on renvoie tout, au cas où le dernier envoi attendait encore son tour.
  if (texte === texteEnvoye && !(rapide && texte)) return;
  texteEnvoye = texte;
  envoyer("texte", { texte }, rapide);
}

// Motifs de « Pas satisfait » : écrits au début de la colonne « Message écrit », entre crochets.
function texteComplet() {
  const motifs = note === 1
    ? [...document.querySelectorAll('.motif[aria-pressed="true"]')].map((b) => b.querySelector("b").textContent).join(", ")
    : "";
  return [motifs && `[${motifs}]`, $("texte").value.trim()].filter(Boolean).join(" ").slice(0, 1000);
}

// La case pour écrire s'ouvre juste sous ce que le client vient de toucher.
function ouvrirTexte(sous) {
  sous.after($("texte"));
  $("ecrire").hidden = true;
  $("texte").hidden = false;
  $("texte").focus({ preventScroll: true });
  $("texte").scrollIntoView({ block: "center" });
}

for (const b of document.querySelectorAll(".motif")) {
  b.addEventListener("click", () => {
    const choisi = b.getAttribute("aria-pressed") !== "true";
    b.setAttribute("aria-pressed", String(choisi));
    $("bloc-rappel").hidden = false;
    if (b.id === "autre") {
      if (choisi) ouvrirTexte($("motifs"));
      else if (!$("texte").value.trim()) {
        $("ecrire").after($("texte"));
        $("texte").hidden = true;
        $("ecrire").hidden = false;
      }
    }
    // Un seul toucher suffit : part tout de suite, et arrive même si la page est fermée juste après.
    clearTimeout(attente);
    const texte = (texteEnvoye = texteComplet());
    planifier("texte", () => poster({ champ: "texte", texte }, true));
  });
}

$("ecrire").addEventListener("click", () => ouvrirTexte($("ecrire")));

// Numéro du client pas satisfait : recopié dans les coordonnées, il part avec elles et n'est pas redemandé.
$("rappel").addEventListener("input", () => {
  $("rappel").removeAttribute("aria-invalid");
  $("message").textContent = "";
  $("contact").elements.tel.value = $("rappel").value;
  clearTimeout(attenteContact);
  attenteContact = setTimeout(envoyerContact, 1000);
});
$("rappel").addEventListener("change", () => envoyerContact());
$("texte").addEventListener("input", () => {
  majAccord();
  clearTimeout(attente);
  attente = setTimeout(envoyerTexte, 1500);
});
$("texte").addEventListener("change", () => envoyerTexte());
// Page quittée ou téléphone verrouillé en pleine phrase.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "hidden") return;
  envoyerTexte(true);
  envoyerContact(true);
});

$("public").addEventListener("change", () => envoyer("accord", { public: $("public").checked }));

// Attend les envois en cours avant de changer d'écran.
async function terminer(bouton, message, suite) {
  const libelle = bouton.textContent;
  bouton.disabled = true;
  bouton.textContent = "Envoi en cours…";
  message.textContent = "";
  const ok = await toutEnvoye();
  bouton.disabled = false;
  bouton.textContent = libelle;
  if (ok) suite();
  else message.textContent = "Pas de connexion. Touchez encore le bouton.";
}

// Passage immédiat : les envois continuent en arrière-plan, le dernier bouton les attend.
$("envoyer").addEventListener("click", () => {
  if (note === 1 && !REGLES.tel[0]($("rappel").value)) {
    $("bloc-rappel").hidden = false;
    $("rappel").setAttribute("aria-invalid", "true");
    $("message").textContent = "Écrivez votre numéro de téléphone pour que nous puissions vous rappeler.";
    $("rappel").focus({ preventScroll: true });
    $("rappel").scrollIntoView({ block: "center" });
    return;
  }
  envoyerTexte();
  // Case cochée d'avance : l'accord n'est noté que si le client l'a eue sous les yeux en envoyant son avis.
  if (!$("accord").hidden) envoyer("accord", { public: $("public").checked });
  envoyer("fin");
  aller("ecran-contact");
});

function merci() {
  $("texte-merci").textContent = note === 1 ? "Nous allons faire de notre mieux pour vous satisfaire." : "À très bientôt.";
  // Règle Google : le même bouton pour tout le monde, quelle que soit la note.
  if (CONFIG.google) {
    $("google").href = CONFIG.google;
    $("google").hidden = false;
  }
  if (note === 1 && CONFIG.whatsapp) {
    $("whatsapp").href = "https://wa.me/" + CONFIG.whatsapp;
    $("whatsapp").hidden = false;
  }
  montrer("ecran-merci");
}

// Coordonnées : les 3 cases sont obligatoires.
const REGLES = {
  nom: [(v) => v, "votre nom et prénom"],
  tel: [(v) => v.replace(/\D/g, "").length >= 6, "votre numéro de téléphone"],
  email: [(v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "votre adresse e-mail"],
};

// Envoi sans attendre le bouton : dès que le client s'arrête, change de case ou quitte la page.
let attenteContact = null;
let contactEnvoye = "\n\n"; // trois cases vides

function envoyerContact(rapide) {
  clearTimeout(attenteContact);
  const valeurs = Object.fromEntries(Object.keys(REGLES).map((n) => [n, $("contact").elements[n].value.trim()]));
  const etat = Object.values(valeurs).join("\n");
  // Page quittée : on renvoie tout, au cas où le dernier envoi attendait encore son tour.
  if (etat === contactEnvoye && !(rapide && etat.trim())) return;
  contactEnvoye = etat;
  envoyer("contact", valeurs, rapide);
}

$("contact").addEventListener("input", (e) => {
  e.target.removeAttribute("aria-invalid");
  $("message-contact").textContent = "";
  clearTimeout(attenteContact);
  attenteContact = setTimeout(envoyerContact, 1000);
});
$("contact").addEventListener("change", () => envoyerContact());

$("contact").addEventListener("submit", (e) => {
  e.preventDefault();
  const fautes = []; // toutes les cases à corriger, dans l'ordre de l'écran
  for (const [nom, [valide, libelle]] of Object.entries(REGLES)) {
    const champ = $("contact").elements[nom];
    const ok = Boolean(valide(champ.value.trim()));
    champ.setAttribute("aria-invalid", String(!ok));
    if (!ok) fautes.push({ nom, champ, libelle });
  }
  if (fautes.length) {
    // Le message nomme tout ce qui manque.
    const noms = fautes.map((f) => f.libelle);
    const dernier = noms.pop();
    const liste = noms.length ? `${noms.join(", ")} et ${dernier}` : dernier;
    const exemple = fautes.some((f) => f.nom === "email") ? " Exemple d'e-mail : nom@gmail.com" : "";
    $("message-contact").textContent = `Écrivez ${liste}.${exemple}`;
    fautes[0].champ.focus({ preventScroll: true });
    fautes[0].champ.scrollIntoView({ block: "center" });
    return;
  }
  envoyerContact();
  terminer($("envoyer-contact"), $("message-contact"), merci);
});
