// Vérification de data/medicaments.json avec la Base de données publique des médicaments (BDPM).
// Contrôles automatiques, à relire : le rapport signale des écarts, il ne corrige rien.
//
// Usage : node scripts/verifier-bdpm.mjs [dossier des fichiers BDPM] [fichier du rapport]
// Fichiers BDPM utilisés (téléchargés si absents du dossier) : CIS_bdpm.txt, CIS_COMPO_bdpm.txt,
// CIS_CPD_bdpm.txt, CIS_CIP_bdpm.txt. Rapport par défaut : rapports/verification-bdpm.md.

import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RACINE = fileURLToPath(new URL("..", import.meta.url));
const DOSSIER = process.argv[2] || join(RACINE, ".bdpm");
const RAPPORT = process.argv[3] || join(RACINE, "rapports", "verification-bdpm.md");
const URL_BDPM = "https://base-donnees-publique.medicaments.gouv.fr/download/file/";
const FICHIERS = ["CIS_bdpm.txt", "CIS_COMPO_bdpm.txt", "CIS_CPD_bdpm.txt", "CIS_CIP_bdpm.txt"];

const normaliser = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
  .toLowerCase().replace(/[’']/g, " ").replace(/\s+/g, " ").trim();

// Écriture des dosages unifiée : "POUR CENT" = %, "microgrammes" = µg, zéros décimaux inutiles retirés.
const unifierDosages = (s) => normaliser(s).replace(/\s*pour\s*cent/g, " %").replace(/microgrammes?/g, "µg")
  .replace(/milligrammes?/g, "mg").replace(/(\d+),(\d*?)0+(?!\d)/g, (m, e, d) => (d ? e + "," + d : e));

// Racines d'une substance, pour rapprocher un acide de son sel (acide fusidique, fusidate de sodium).
const MOTS_SELS = new Set(["acide", "sodium", "sodique", "potassium", "calcium", "chlorhydrate", "trihydratee", "anhydre", "lysine"]);
const racine = (s) => normaliser(s).replace(/[()-]/g, " ").split(" ")
  .filter((x) => x.length > 3 && !MOTS_SELS.has(x)).map((x) => x.slice(0, 5));

// Formes galéniques, pour ne comparer une ligne qu'aux spécialités de même forme.
const FORMES = ["creme", "pommade", "gel", "lotion", "shampooing", "mousse", "emulsion", "solution buvable", "suspension buvable",
  "sirop", "gouttes", "comprime", "gelule", "capsule", "collyre", "injectable", "emplatre", "pansement", "vernis", "poudre", "granules", "sachet"];
const formesDe = (s) => FORMES.filter((f) => normaliser(s).includes(f));

async function lire(nom) {
  const chemin = join(DOSSIER, nom);
  try { await access(chemin); } catch {
    await mkdir(DOSSIER, { recursive: true });
    const rep = await fetch(URL_BDPM + nom);
    if (!rep.ok) throw new Error(`BDPM : ${nom} non téléchargé (HTTP ${rep.status})`);
    await writeFile(chemin, Buffer.from(await rep.arrayBuffer()));
  }
  const brut = await readFile(chemin);
  // Les fichiers sont en Latin-1, sauf CIS_CIP (UTF-8) : décodage UTF-8 si valide, sinon Latin-1.
  const utf8 = new TextDecoder("utf-8", { fatal: false }).decode(brut);
  const texte = utf8.includes("�") ? new TextDecoder("latin1").decode(brut) : utf8;
  return texte.split(/\r?\n/).filter(Boolean).map((l) => l.split("\t"));
}

// Nom commercial : début de la ligne d'ordonnance, avant la parenthèse de la molécule.
export function nomCommercial(ligne) {
  const m = /^([^(:]+?)\s*\(/.exec(ligne || "");
  return m ? m[1].trim() : null;
}

// Dosages écrits dans la ligne ("200 mg", "0,05%", "500 µg/g"), normalisés pour comparaison.
export function dosages(texte) {
  const res = [];
  const re = /(\d+(?:[.,]\d+)?)\s*(mg|g|µg|ui|%|mg\/ml|µg\/g)(?![a-z])/gi;
  for (const m of unifierDosages(texte).replace(/\(([^)]*)\)/g, " ").matchAll(re)) {
    res.push(m[1].replace(".", ",") + " " + m[2].toLowerCase().replace(" ", ""));
  }
  return [...new Set(res)];
}

export function analyser(lignes, bdpm) {
  const { specialites, compo, cpd, cip } = bdpm;
  const ecarts = [];
  const signaler = (l, type, detail) => ecarts.push({ nom: l.nom, id: l.id, type, detail });
  for (const l of lignes) {
    if (l.magistrale || /^8\./.test(l.famille || "") || l.statutAMM === "Sans AMM (dispositif ou produit)") continue;
    const marque = nomCommercial(l.ligne);
    if (!marque || /^(preparation|emollient)/.test(normaliser(marque))) continue;
    const cle = normaliser(marque);
    const specs = specialites.filter((s) => normaliser(s.nom).startsWith(cle + " ") || normaliser(s.nom).startsWith(cle + ","));
    if (!specs.length) { signaler(l, "Spécialité introuvable", `"${marque}" absent de la BDPM (nom commercial à vérifier ou générique).`); continue; }
    const commerc = specs.filter((s) => /^Commercialis/.test(s.etat));
    if (!commerc.length) signaler(l, "Non commercialisée", `${specs.length} présentation(s) "${marque}" trouvée(s), aucune commercialisée.`);
    const avant = (l.ligne || "").split(":")[0];
    const doses = dosages(avant);
    // Spécialités comparables : commercialisées, de même forme, puis de même dosage quand il est écrit.
    let actives = commerc.length ? commerc : specs;
    const formes = formesDe(avant);
    const memeForme = actives.filter((s) => formesDe(s.nom + " " + s.forme).some((f) => formes.includes(f)));
    if (formes.length && memeForme.length) actives = memeForme;
    const memeDose = actives.filter((s) => doses.some((d) => unifierDosages(s.nom).replace(/\s/g, "").includes(d.replace(/\s/g, ""))));
    if (memeDose.length) actives = memeDose;

    // Molécules
    const substances = new Set(actives.flatMap((s) => (compo.get(s.cis) || []).map(normaliser)));
    const racinesBdpm = new Set([...substances].flatMap(racine));
    const voulues = normaliser(l.molecule).split(/\s*(?:,|\bet\b|\+)\s*/).filter(Boolean);
    const absentes = voulues.filter((v) => !racine(v).some((r) => racinesBdpm.has(r)));
    if (voulues.length && absentes.length) {
      signaler(l, "Molécule", `${absentes.join(", ")} non retrouvé(e) dans la composition de ${marque} (BDPM : ${[...substances].slice(0, 4).join(", ")}).`);
    }

    // Dosage écrit dans la ligne, cherché dans le libellé des spécialités commercialisées
    if (doses.length && !memeDose.length) {
      signaler(l, "Dosage ou forme", `${doses.join(", ")} non retrouvé parmi les spécialités ${marque} commercialisées (${(commerc.length ? commerc : specs).slice(0, 3).map((s) => s.nom).join(" ; ")}).`);
    } else if (formes.length && !memeForme.length) {
      signaler(l, "Dosage ou forme", `Forme (${formes.join(", ")}) non retrouvée parmi les spécialités ${marque} commercialisées (${(commerc.length ? commerc : specs).slice(0, 3).map((s) => s.nom).join(" ; ")}).`);
    }

    // Conditions de prescription
    const cond = new Set(actives.flatMap((s) => cpd.get(s.cis) || []).map(normaliser));
    const pih = [...cond].some((c) => c.includes("prescription initiale hospitaliere"));
    const reserve = [...cond].some((c) => c.includes("reservee aux specialistes") || c.includes("reservee a certains specialistes") || c.includes("reservee aux medecins"));
    const stup = [...cond].some((c) => c.includes("stupefiant") || c.includes("ordonnance securisee"));
    const base = new Set(l.conditions || []);
    if (pih && !base.has("Prescription initiale hospitalière")) signaler(l, "Conditions", "BDPM : prescription initiale hospitalière, absente de la base.");
    if (!pih && base.has("Prescription initiale hospitalière")) signaler(l, "Conditions", "Base : prescription initiale hospitalière, non retrouvée dans la BDPM.");
    if (reserve && !base.has("Réservé à certains spécialistes")) signaler(l, "Conditions", "BDPM : prescription réservée à certains spécialistes, absente de la base.");
    if (stup && !base.has("Ordonnance sécurisée")) signaler(l, "Conditions", "BDPM : stupéfiant ou ordonnance sécurisée, absent de la base.");

    // Remboursement (taux des présentations commercialisées)
    const taux = actives.flatMap((s) => (cip.get(s.cis) || []).filter((p) => /commercialisation/i.test(p.etat)).map((p) => p.taux)).filter((t) => t !== undefined);
    if (taux.length) {
      const rembourse = taux.some((t) => /\d/.test(t));
      if (rembourse && l.remboursement === "Non remboursé") signaler(l, "Remboursement", `Base : non remboursé ; BDPM : spécialité remboursable (taux ${[...new Set(taux.filter(Boolean).map((t) => t.replace(" ", "")))].join(", ")}). Si l'indication n'est pas remboursable, prévoir la mention NR.`);
      if (!rembourse && (l.remboursement === "Remboursé" || l.remboursement === "Remboursement sous conditions")) signaler(l, "Remboursement", "Base : remboursé ; BDPM : aucune présentation commercialisée avec un taux de remboursement.");
      if (l.remboursement === "À vérifier") signaler(l, "Remboursement à compléter", rembourse ? `BDPM : taux ${[...new Set(taux.filter(Boolean).map((t) => t.replace(" ", "")))].join(", ")}.` : "BDPM : aucun taux de remboursement.");
    }
  }
  return ecarts;
}

async function principal() {
  const donnees = JSON.parse(await readFile(join(RACINE, "data", "medicaments.json"), "utf8"));
  const [cisRows, compoRows, cpdRows, cipRows] = await Promise.all(FICHIERS.map(lire));
  const specialites = cisRows.map((r) => ({ cis: r[0], nom: r[1], forme: r[2], etat: r[6] || "" }));
  const compo = new Map();
  for (const r of compoRows) if (r[6] === "SA") { if (!compo.has(r[0])) compo.set(r[0], []); compo.get(r[0]).push(r[3]); }
  const cpd = new Map();
  for (const r of cpdRows) { if (!cpd.has(r[0])) cpd.set(r[0], []); cpd.get(r[0]).push(r[1]); }
  const cip = new Map();
  for (const r of cipRows) { if (!cip.has(r[0])) cip.set(r[0], []); cip.get(r[0]).push({ etat: r[4] || "", taux: (r[8] || "").trim() }); }

  const ecarts = analyser(donnees.lignes, { specialites, compo, cpd, cip });
  const types = [...new Set(ecarts.map((e) => e.type))];
  const md = [`# Vérification BDPM`, ``,
    `Données : ${donnees.lignes.length} lignes (export du ${donnees.genere || "?"}). Contrôles automatiques à relire, rien n'est corrigé.`,
    `Non contrôlé par ce script : âge minimal et posologies (texte du RCP), statut de médicament d'exception.`, ``];
  for (const t of types) {
    const liste = ecarts.filter((e) => e.type === t);
    md.push(`## ${t} (${liste.length})`, ``, `| Ligne | Écart |`, `|---|---|`);
    for (const e of liste) md.push(`| ${e.nom.replace(/\|/g, "/")} | ${e.detail.replace(/\|/g, "/")} |`);
    md.push(``);
  }
  await mkdir(dirname(RAPPORT), { recursive: true });
  await writeFile(RAPPORT, md.join("\n"));
  console.log(`${ecarts.length} écart(s) : ${types.map((t) => `${t} ${ecarts.filter((e) => e.type === t).length}`).join(", ")}. Rapport : ${RAPPORT}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  principal().catch((e) => { console.error(e.message); process.exit(1); });
}
