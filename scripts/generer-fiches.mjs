// Génère un PDF par fiche conseils ("Conseils détaillés" de la base Pathologies) dans <dossier>/fiches,
// avec fiches/index.json (liste des fichiers) lu par le module pour afficher les liens.
// Utilise la même mise en page que l'impression du module (htmlFiche, bloc LOGIQUE de index.html).
// Si NOTION_TOKEN existe, chaque fiche nouvelle ou modifiée (empreinte différente) est déposée dans la base
// Notion "Fiches conseils (PDF)" avec son PDF, et repasse à "À relire". Fiche inchangée : rien n'est modifié.
// Lancer : node scripts/generer-fiches.mjs _site   (Playwright et Chromium requis)
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import vm from "node:vm";
import { chromium } from "playwright";

const racine = new URL("../", import.meta.url);
const sortie = join(process.argv[2] || "_site", "fiches");

const html = await readFile(new URL("index.html", racine), "utf8");
const debut = html.indexOf("// === LOGIQUE DEBUT ===");
const fin = html.indexOf("// === LOGIQUE FIN ===");
if (!(debut > 0 && fin > debut)) throw new Error("Marqueurs LOGIQUE introuvables dans index.html");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(html.slice(debut, fin) + "\n;globalThis.__ = { fichierFiche, htmlFiche, empreinteFiche };", ctx);
const { fichierFiche, htmlFiche, empreinteFiche } = ctx.__;

const donnees = JSON.parse(await readFile(new URL("data/medicaments.json", racine), "utf8"));
const fiches = (donnees.pathologies || [])
  .filter((p) => p && p.nom && p.conseilsDetailles)
  .map((p) => ({ id: p.id, nom: p.nom, consignes: p.conseilsDetailles.split("\n").map((t) => t.replace(/^-\s*/, "").trim()).filter(Boolean) }))
  .filter((f) => f.consignes.length);

await mkdir(sortie, { recursive: true });
const date = new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const navigateur = await chromium.launch();
const page = await navigateur.newPage();
const fichiers = [];
for (const f of fiches) {
  const nom = fichierFiche(f.nom);
  await page.setContent(htmlFiche(f), { waitUntil: "load" });
  await page.pdf({
    path: join(sortie, nom),
    format: "A4",
    preferCSSPageSize: true,
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font:8pt Arial,sans-serif;color:#555;width:100%;padding:0 18mm;display:flex;justify-content:space-between">`
      + `<span>Wikipediatrie, fiche du ${date}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
  });
  fichiers.push(nom);
  f.fichier = nom;
}
await navigateur.close();
await writeFile(join(sortie, "index.json"), JSON.stringify(fichiers) + "\n", "utf8");
console.log(`${fichiers.length} fiches PDF générées dans ${sortie}.`);

// ---------- Dépôt dans la base Notion "Fiches conseils (PDF)" ----------
const ID_FICHES = "42e19207-651b-81fb-ab16-000b07ce65d7";
const URL_SITE = "https://benkisim.github.io/module-ordonnance/";
const VERSION_API = "2025-09-03";
const jeton = process.env.NOTION_TOKEN;

async function notion(chemin, corps, methode = "POST") {
  const rep = await fetch("https://api.notion.com/v1/" + chemin, {
    method: methode,
    headers: { Authorization: `Bearer ${jeton}`, "Notion-Version": VERSION_API, "Content-Type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (!rep.ok) throw new Error(`Notion ${rep.status} sur ${chemin} : ${(await rep.text()).slice(0, 300)}`);
  return rep.json();
}

async function deposerPdf(chemin, nom) {
  const envoi = await notion("file_uploads", { filename: nom, content_type: "application/pdf" });
  const formulaire = new FormData();
  formulaire.append("file", new Blob([await readFile(chemin)], { type: "application/pdf" }), nom);
  const rep = await fetch(envoi.upload_url || `https://api.notion.com/v1/file_uploads/${envoi.id}/send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${jeton}`, "Notion-Version": VERSION_API },
    body: formulaire,
  });
  if (!rep.ok) throw new Error(`Envoi du PDF ${nom} refusé (${rep.status}) : ${(await rep.text()).slice(0, 300)}`);
  return envoi.id;
}

const sansTirets = (id) => String(id || "").replace(/-/g, "");

async function synchroniserNotion() {
  const pages = [];
  let curseur;
  do {
    const r = await notion(`data_sources/${ID_FICHES}/query`, curseur ? { page_size: 100, start_cursor: curseur } : { page_size: 100 });
    pages.push(...r.results);
    curseur = r.has_more ? r.next_cursor : undefined;
  } while (curseur);
  const parPathologie = new Map();
  for (const p of pages) for (const r of p.properties?.Pathologie?.relation || []) parPathologie.set(sansTirets(r.id), p);
  const aujourdhui = new Date().toISOString().slice(0, 10);
  let n = 0;
  for (const f of fiches) {
    const existante = parPathologie.get(sansTirets(f.id));
    const empreinte = empreinteFiche(f);
    const actuelle = (existante?.properties?.Empreinte?.rich_text || []).map((t) => t.plain_text).join("");
    if (existante && actuelle === empreinte) continue;
    const idFichier = await deposerPdf(join(sortie, f.fichier), f.fichier);
    const proprietes = {
      Fiche: { title: [{ text: { content: "Fiche patient : " + f.nom } }] },
      Pathologie: { relation: [{ id: f.id }] },
      PDF: { files: [{ type: "file_upload", file_upload: { id: idFichier }, name: f.fichier }] },
      "Lien publié": { url: URL_SITE + "fiches/" + f.fichier },
      "Générée le": { date: { start: aujourdhui } },
      Empreinte: { rich_text: [{ text: { content: empreinte } }] },
      Relecture: { select: { name: "À relire" } },
    };
    if (existante) await notion(`pages/${existante.id}`, { properties: proprietes }, "PATCH");
    else await notion("pages", { parent: { type: "data_source_id", data_source_id: ID_FICHES }, properties: proprietes });
    n++;
  }
  console.log(`Notion : ${n} fiche(s) nouvelle(s) ou modifiée(s) déposée(s), ${fiches.length - n} inchangée(s).`);
}

if (jeton) {
  try { await synchroniserNotion(); } catch (e) {
    console.warn("::warning::Fiches non déposées dans Notion (erreur 403 : intégration non connectée à la base Fiches conseils (PDF), ou capacités \"Insérer du contenu\" et \"Modifier le contenu\" non cochées dans les réglages de l'intégration) : " + e.message);
  }
} else {
  console.log("NOTION_TOKEN absent : fiches non déposées dans Notion.");
}
