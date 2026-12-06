// Génère un PDF par fiche conseils ("Conseils détaillés" de la base Pathologies) dans <dossier>/fiches,
// avec fiches/index.json (liste des fichiers) lu par le module pour afficher les liens.
// Utilise la même mise en page que l'impression du module (htmlFiche, bloc LOGIQUE de index.html).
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
vm.runInContext(html.slice(debut, fin) + "\n;globalThis.__ = { fichierFiche, htmlFiche };", ctx);
const { fichierFiche, htmlFiche } = ctx.__;

const donnees = JSON.parse(await readFile(new URL("data/medicaments.json", racine), "utf8"));
const fiches = (donnees.pathologies || [])
  .filter((p) => p && p.nom && p.conseilsDetailles)
  .map((p) => ({ nom: p.nom, consignes: p.conseilsDetailles.split("\n").map((t) => t.replace(/^-\s*/, "").trim()).filter(Boolean) }))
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
}
await navigateur.close();
await writeFile(join(sortie, "index.json"), JSON.stringify(fichiers) + "\n", "utf8");
console.log(`${fichiers.length} fiches PDF générées dans ${sortie}.`);
