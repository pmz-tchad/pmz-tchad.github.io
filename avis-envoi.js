// Envoie chaque réponse au tableau Google dès qu'elle existe.
// Identifiant de cet avis : une visite = une ligne.
const ID = "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
  (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));

const files = {};         // un envoi à la fois par champ, dans l'ordre
const versions = {};      // seul le dernier état d'un champ compte
const rates = new Map();  // envois à refaire

async function poster(corps, rapide) {
  if (!CONFIG.recepteur) return; // page de test : rien ne part
  const r = await fetch(CONFIG.recepteur, {
    method: "POST",
    body: JSON.stringify({ id: ID, ...corps }),
    keepalive: rapide,
  });
  if (!(await r.json()).ok) throw new Error("refus");
}

function planifier(champ, tache) {
  const version = (versions[champ] = (versions[champ] || 0) + 1);
  rates.delete(champ);
  files[champ] = (files[champ] || Promise.resolve()).then(async () => {
    for (let essai = 0; essai < 3; essai++) {
      if (version !== versions[champ]) return;
      try {
        return await tache();
      } catch {
        await new Promise((ok) => setTimeout(ok, 1500 * (essai + 1)));
      }
    }
    if (version === versions[champ]) rates.set(champ, tache);
  });
}

function envoyer(champ, valeurs = {}, rapide = false) {
  const tache = () => poster({ champ, ...valeurs }, rapide);
  // Page quittée : partir tout de suite, sans attendre l'envoi précédent.
  if (rapide) tache().catch(() => {});
  planifier(champ, tache);
}

function enBase64(blob) {
  return new Promise((ok, non) => {
    const l = new FileReader();
    l.onload = () => ok(l.result.slice(l.result.indexOf("base64,") + 7));
    l.onerror = () => non(l.error);
    l.readAsDataURL(blob);
  });
}

// blob vide (null) = le client a effacé.
function envoyerFichier(champ, blob) {
  planifier(champ, async () => poster(blob
    ? { champ, type: blob.type || "video/mp4", donnees: await enBase64(blob) }
    : { champ }));
}

// Attend la fin de tous les envois. Faux si l'un d'eux a échoué.
async function toutEnvoye() {
  for (const [champ, tache] of [...rates]) planifier(champ, tache);
  await Promise.all(Object.values(files));
  return rates.size === 0;
}

window.addEventListener("online", toutEnvoye);
