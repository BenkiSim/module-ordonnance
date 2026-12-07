// Recopie sur le site les fiches PDF déposées dans la base Notion "Fiches conseils (PDF)" (GEMUB, aphtes...)
// et reliées à une pathologie : <dossier>/fiches/notion/<titre>.pdf, liste dans <dossier>/fiches/notion.json
// (titre, fichier, pathologies) lue par le module. Les liens Notion vers les fichiers expirent au bout d'une
// heure : les PDF sont donc téléchargés à chaque publication.
// PDF pris dans la propriété "PDF", sinon premier fichier PDF du contenu de la page (glisser-déposer).
// Les fiches générées depuis "Conseils détaillés" (propriété "Empreinte" remplie) sont ignorées : déjà publiées.
// Fiches sans pathologie : non publiées, listées "à rattacher".
// Lancer : NOTION_TOKEN=xxx node scripts/publier-fiches-notion.mjs _site
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import vm from "node:vm";

const ID_FICHES = "42e19207-651b-81fb-ab16-000b07ce65d7";
const VERSION_API = "2025-09-03";
const racine = new URL("../", import.meta.url);
const dossier = join(process.argv[2] || "_site", "fiches");
const jeton = process.env.NOTION_TOKEN;

const html = await readFile(new URL("index.html", racine), "utf8");
const debut = html.indexOf("// === LOGIQUE DEBUT ===");
const fin = html.indexOf("// === LOGIQUE FIN ===");
if (!(debut > 0 && fin > debut)) throw new Error("Marqueurs LOGIQUE introuvables dans index.html");
const ctx = {};
vm.createContext(ctx);
vm.runInContext(html.slice(debut, fin) + "\n;globalThis.__ = { fichierFiche, titreFicheNotion };", ctx);
const { fichierFiche, titreFicheNotion } = ctx.__;

const sansTirets = (id) => String(id || "").replace(/-/g, "");
const donnees = JSON.parse(await readFile(new URL("data/medicaments.json", racine), "utf8"));
const nomsParId = new Map((donnees.pathologies || []).map((p) => [sansTirets(p.id), p.nom]));

async function notion(chemin, corps) {
  const rep = await fetch("https://api.notion.com/v1/" + chemin, {
    method: corps ? "POST" : "GET",
    headers: { Authorization: `Bearer ${jeton}`, "Notion-Version": VERSION_API, "Content-Type": "application/json" },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (!rep.ok) throw new Error(`Notion ${rep.status} sur ${chemin} : ${(await rep.text()).slice(0, 300)}`);
  return rep.json();
}

const urlFichier = (f) => (f && (f.file?.url || f.external?.url)) || null;

// Adresse du PDF : propriété "PDF", sinon premier bloc fichier ou PDF du contenu de la page.
async function adressePdf(page) {
  for (const f of page.properties?.PDF?.files || []) {
    const u = urlFichier(f);
    if (u) return u;
  }
  let curseur;
  do {
    const r = await notion(`blocks/${page.id}/children?page_size=100` + (curseur ? `&start_cursor=${curseur}` : ""));
    for (const b of r.results) {
      if (b.type === "pdf") return urlFichier(b.pdf);
      if (b.type === "file") {
        const nom = b.file?.name || "";
        const u = urlFichier(b.file);
        if (u && (/\.pdf$/i.test(nom) || /\.pdf(\?|$)/i.test(u))) return u;
      }
    }
    curseur = r.has_more ? r.next_cursor : undefined;
  } while (curseur);
  return null;
}

async function principal() {
  const pages = [];
  let curseur;
  do {
    const r = await notion(`data_sources/${ID_FICHES}/query`, curseur ? { page_size: 100, start_cursor: curseur } : { page_size: 100 });
    pages.push(...r.results.filter((p) => !p.in_trash && !p.archived));
    curseur = r.has_more ? r.next_cursor : undefined;
  } while (curseur);

  await mkdir(join(dossier, "notion"), { recursive: true });
  const liste = [];
  const aRattacher = [];
  const fichiersPris = new Set();
  for (const page of pages) {
    const p = page.properties || {};
    if ((p.Empreinte?.rich_text || []).length) continue;
    const titre = titreFicheNotion((p.Fiche?.title || []).map((t) => t.plain_text).join(""));
    if (!titre) continue;
    const pathologies = (p.Pathologie?.relation || []).map((r) => nomsParId.get(sansTirets(r.id))).filter(Boolean);
    if (!pathologies.length) { aRattacher.push(titre); continue; }
    const adresse = await adressePdf(page);
    if (!adresse) { console.warn(`::warning::Fiche "${titre}" : aucun PDF trouvé (propriété PDF ou contenu de la page).`); continue; }
    const rep = await fetch(adresse);
    const octets = Buffer.from(await rep.arrayBuffer());
    if (!rep.ok || octets.subarray(0, 4).toString() !== "%PDF") {
      console.warn(`::warning::Fiche "${titre}" : téléchargement impossible ou fichier non PDF (${rep.status}).`);
      continue;
    }
    let fichier = fichierFiche(titre);
    for (let i = 2; fichiersPris.has(fichier); i++) fichier = fichierFiche(titre + " " + i);
    fichiersPris.add(fichier);
    await writeFile(join(dossier, "notion", fichier), octets);
    liste.push({ titre, fichier, pathologies });
  }
  liste.sort((a, b) => a.titre.localeCompare(b.titre, "fr"));
  await writeFile(join(dossier, "notion.json"), JSON.stringify(liste, null, 2) + "\n", "utf8");
  console.log(`${liste.length} fiche(s) PDF Notion publiée(s) dans ${dossier}/notion.`);
  if (aRattacher.length) {
    console.warn(`::warning::Fiches Notion à rattacher à une pathologie (non publiées) : ${aRattacher.join(", ")}.`);
  }
}

if (!jeton) {
  console.log("NOTION_TOKEN absent : fiches Notion non publiées.");
} else {
  await principal();
}
