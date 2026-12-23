// Tests du module (logique de calcul, ordre des lignes, mentions) et du script d'export.
// Lancer : node tests/run-tests.mjs
// Exécutés automatiquement avant chaque publication : un test en échec bloque la mise en ligne.

import { readFile } from "node:fs/promises";
import vm from "node:vm";
import assert from "node:assert/strict";
import { convertirPack, convertirExamen, convertirPage, convertirPathologie, controler, texteMultiligne, bilansSansExamen } from "../scripts/export-notion.mjs";

const racine = new URL("..", import.meta.url);
const html = await readFile(new URL("index.html", racine), "utf8");
const debut = html.indexOf("// === LOGIQUE DEBUT ===");
const fin = html.indexOf("// === LOGIQUE FIN ===");
assert.ok(debut > 0 && fin > debut, "Marqueurs LOGIQUE DEBUT / FIN introuvables dans index.html");
const code = html.slice(debut, fin);
const ctx = {};
vm.createContext(ctx);
vm.runInContext(code + "\n;globalThis.__ = { nomAffiche, cibleTherapeutique, voiesCiblees, estTherapieInnovante, cleProduit, FORMES_GALENIQUES, formesDisponibles, appliquerForme, construireExamens, formaterBilan, alertesIGRA, groupesExamens, examensProposes, alertesBilansProposes, fichesConseils, fichierFiche, titreFicheNotion, fichesNotionChoisies, htmlFiche, empreinteFiche, fusionnerEdition, formaterPreparation, texteDuree, dureeLigneJours, MENTION_PMR, calculerDose, surfaceCorporelle, nombreInjections, comptePatchs, estPatchInjection, genererTexteLigne, construireOrdonnance, comparerLignes, formatMg, lirePoids, descriptionCalcul, filtrerAge, ammDansContexte, TITRE_CONSEILS, MENTION_HORS_AMM, indexPathologies, rechercherPathologies, memeNom, indexLiees, PREFIXE_CONSIGNES };", ctx);
const M = ctx.__;
const { nomAffiche, cibleTherapeutique, voiesCiblees, estTherapieInnovante } = M;

const fixture = JSON.parse(await readFile(new URL("tests/fixture.json", racine), "utf8")).lignes;
const L = (id) => {
  const l = fixture.find((x) => x.id === id);
  assert.ok(l, "Ligne de test introuvable : " + id);
  return l;
};

let n = 0;
const echecs = [];
function test(nom, fn) {
  n++;
  try { fn(); } catch (e) { echecs.push(nom + "\n   " + e.message); }
}
const ligne = (id, poids) => M.genererTexteLigne(L(id), M.calculerDose(L(id), poids));

test("Nom affiché : DCI puis nom commercial entre parenthèses", () => {
  const l = (nom, ligne, autres) => Object.assign({ nom, ligne, famille: "6. Traitements systémiques", molecule: "" }, autres || {});
  assert.equal(nomAffiche(l("Dupixent, 60 kg et plus", "Dupixent (dupilumab) 300 mg solution injectable : 1 injection")), "Dupilumab (Dupixent), 60 kg et plus");
  assert.equal(nomAffiche(l("Doxycycline 100 mg, acné", "Doxy (doxycycline) comprimé 100 mg : 1 comprimé")), "Doxycycline (Doxy) 100 mg, acné");
  assert.equal(nomAffiche(l("Colchicine 1 mg par jour", "Colchicine Opocalcium (colchicine) comprimé 1 mg : 1 comprimé")), "Colchicine 1 mg par jour");
  assert.equal(nomAffiche(l("Acitrétine PM", "Préparation magistrale (acitrétine 5 mg, excipient qsp 1 gélule) gélule : 1 gélule", { magistrale: true })), "Acitrétine PM");
  assert.equal(nomAffiche(l("Éviter le soleil", "Éviter le soleil", { famille: "8. Conseils" })), "Éviter le soleil");
});
test("Thérapies ciblées : cible et voie par DCI, résumé par voie", () => {
  const dup = { nom: "Dupixent", ligne: "Dupixent (dupilumab) 300 mg : 1 injection", molecule: "dupilumab", famille: "6. Traitements systémiques" };
  const sec = { nom: "Cosentyx", ligne: "Cosentyx (sécukinumab) 150 mg : 1 injection", molecule: "sécukinumab", famille: "6. Traitements systémiques" };
  const amox = { nom: "Clamoxyl", ligne: "Clamoxyl (amoxicilline) : 1 dose", molecule: "amoxicilline", famille: "6. Traitements systémiques" };
  assert.equal(cibleTherapeutique(dup).cible, "Anti-IL-4Rα");
  assert.equal(cibleTherapeutique(sec).voie, "Th17 (IL-23/IL-17)");
  assert.equal(cibleTherapeutique(amox), null);
  const v = voiesCiblees([sec, dup, amox, dup]);
  assert.equal(v.map((x) => x.voie).join(" ; "), "Th2 ; Th17 (IL-23/IL-17)");
  assert.equal(v[0].produits.length, 1);
  assert.equal(v[0].produits[0].nom, "Dupilumab (Dupixent)");
  assert.equal(v[0].lignes.length, 2);
  assert.ok(/inflammation de type 2/.test(v[0].inactivee));
  assert.ok(/IL-23\/IL-17/.test(cibleTherapeutique(sec).inactivee));
  assert.equal(estTherapieInnovante(dup), true);
  assert.equal(estTherapieInnovante({ nom: "MTX", ligne: "Metoject (méthotrexate) : 1", molecule: "méthotrexate", famille: "6. Traitements systémiques" }), false);
  assert.equal(estTherapieInnovante(amox), false);
});
test("Bilans proposés : rappel tant que l'examen lié n'est pas ajouté", () => {
  const ex = [{ id: "b1", nom: "Suivi sous méthotrexate", type: "Biologie", medicaments: ["m1"] },
    { id: "s1", nom: "Injection par infirmier", type: "Soins infirmiers", medicaments: ["m1"] }];
  const sel = [{ id: "m1", nom: "Méthotrexate" }];
  const a = M.alertesBilansProposes(ex, sel, new Set());
  assert.equal(a.length, 1);
  assert.equal(a[0].niveau, "attention");
  assert.ok(a[0].texte.includes("Suivi sous méthotrexate (Méthotrexate)"));
  assert.equal(M.alertesBilansProposes(ex, sel, new Set(["b1"])).length, 0);
  assert.equal(M.alertesBilansProposes(ex, [], new Set()).length, 0);
});

test("Export : ligne avec bilan sans fiche d'examen liée signalée", () => {
  const lignes = [{ id: "a", nom: "A", bilan: "NFS" }, { id: "b", nom: "B", bilan: "NFS" }, { id: "c", nom: "C" }];
  const examens = [{ type: "Biologie", medicaments: ["a"] }, { type: "Soins infirmiers", medicaments: ["b"] }];
  assert.deepEqual(bilansSansExamen(lignes, examens), ["B"]);
});

test("Fiches PDF déposées dans Notion : titre et choix par pathologie", () => {
  assert.equal(M.titreFicheNotion("Fiche patient : Aphtes (GEMUB)"), "Aphtes (GEMUB)");
  assert.equal(M.titreFicheNotion("Langue_géographique_GEMUB"), "Langue géographique GEMUB");
  const liste = [
    { titre: "Perlèche", fichier: "perleche.pdf", pathologies: ["Perlèche"] },
    { titre: "Aphtes", fichier: "aphtes.pdf", pathologies: ["Aphtose buccale", "Stomatite"] },
    { titre: "Sans fichier", pathologies: ["Stomatite"] },
    { titre: "Hygiène", fichier: "hygiene.pdf", pathologies: ["Dermatite atopique de l'enfant"] },
  ];
  assert.deepEqual(M.fichesNotionChoisies(["Stomatite", "Aphtose buccale"], liste).map((f) => f.fichier), ["aphtes.pdf"]);
  assert.deepEqual(M.fichesNotionChoisies(["Dermatite atopique de l enfant", "Perlèche"], liste).map((f) => f.titre), ["Hygiène", "Perlèche"]);
  assert.equal(M.fichesNotionChoisies(["Gale"], liste).length, 0);
  assert.equal(M.fichesNotionChoisies(["Gale"], null).length, 0);
});

test("Fiches PDF : nom de fichier et page échappée", () => {
  assert.equal(M.fichierFiche("Dermite séborrhéique de l'enfant"), "dermite-seborrheique-de-l-enfant.pdf");
  assert.equal(M.fichierFiche("Gale (scabiose)"), "gale-scabiose.pdf");
  const h = M.htmlFiche({ nom: "Gale", consignes: ["Laver le linge à 60 °C", "<b>x</b>"] });
  assert.ok(h.includes("<h1>Conseils : Gale</h1>"));
  assert.ok(h.includes("<li>Laver le linge à 60 °C</li>"));
  assert.ok(h.includes("&lt;b&gt;x&lt;/b&gt;"));
  const e = M.empreinteFiche({ nom: "Gale", consignes: ["A"] });
  assert.match(e, /^[0-9a-f]{8}$/);
  assert.equal(e, M.empreinteFiche({ nom: "Gale", consignes: ["A"] }));
  assert.notEqual(e, M.empreinteFiche({ nom: "Gale", consignes: ["A."] }));
});

// ---------- Injections répétées et patchs anesthésiants ----------
const inj = (o) => Object.assign({ id: "inj", nom: "Injectable", ligne: "Produit (molécule) stylo : 1 injection", molecule: "x",
  famille: "6. Traitements systémiques", conditions: [] }, o);
const patchEmla = { id: "emla", nom: "Emla patch", molecule: "lidocaïne, prilocaïne", famille: "7. Traitements symptomatiques",
  ligne: "Emlapatch (lidocaïne, prilocaïne) pansement adhésif cutané : 1 patch sur le site d'injection, 1 heure avant l'injection", conditions: [] };
test("Injections : rythme régulier, dose d'attaque et début différé", () => {
  assert.equal(M.nombreInjections(inj({ injIntervalle: 14, injAttaque: 2, injDebutRegulier: 14 }), 90), 8);
  assert.equal(M.nombreInjections(inj({ injIntervalle: 56, injAttaque: 2, injDebutRegulier: 84 }), 90), 3);
  assert.equal(M.nombreInjections(inj({ injIntervalle: 28, injAttaque: 5, injDebutRegulier: 56 }), 90), 7);
  assert.equal(M.nombreInjections(inj({ injIntervalle: 7 }), 91), 13);
  assert.equal(M.nombreInjections(inj({ injIntervalle: 28, injParAdministration: 2 }), 182), 14);
  assert.equal(M.nombreInjections(inj({}), 90), null);
  assert.equal(M.nombreInjections(inj({ injIntervalle: 7 }), null), null);
});
test("Patchs : reconnaissance de la ligne Emlapatch", () => {
  assert.equal(M.estPatchInjection(patchEmla), true);
  assert.equal(M.estPatchInjection(Object.assign({}, patchEmla, { ligne: "Emla (lidocaïne, prilocaïne) crème : avant ponction" })), false);
});
test("Patchs : nombre ajouté en fin de ligne selon la durée de l'ordonnance", () => {
  const mtx = inj({ injIntervalle: 7, ligne: "Metoject (méthotrexate) stylo : 1 injection par semaine pendant 3 mois" });
  const r = M.construireOrdonnance([mtx, patchEmla], null, { duree: 3 });
  assert.ok(r.texte.includes("1 heure avant l'injection (13 pansements)"), r.texte);
  assert.ok(r.alertes.some((a) => a.niveau === "info" && a.texte.startsWith("Patchs anesthésiants : 13 pansements")));
  assert.equal(r.propositionPatch, null);
  const sansDuree = M.construireOrdonnance([inj({ injIntervalle: 7 }), patchEmla], null, {});
  assert.ok(sansDuree.alertes.some((a) => a.niveau === "attention" && a.texte.includes("Nombre de pansements non calculé")));
  assert.ok(!sansDuree.texte.includes("pansements)"));
  const dureeLigne = M.construireOrdonnance([mtx, patchEmla], null, {});
  assert.ok(dureeLigne.texte.includes("(13 pansements)"), dureeLigne.texte);
});
test("Patchs : proposés quand une ligne injectable est cochée sans patch", () => {
  const r = M.construireOrdonnance([inj({ injIntervalle: 14, injAttaque: 2, injDebutRegulier: 14 })], null, { duree: 3 });
  assert.equal(r.propositionPatch.total, 8);
  assert.equal(M.construireOrdonnance([inj({})], null, {}).propositionPatch, null);
});

// ---------- Calcul à la surface corporelle (mg/m²) ----------
const mtx = { id: "mtx", nom: "Méthotrexate 2,5 mg (mg/m²)", famille: "6. Traitements systémiques", magistrale: false,
  ligne: "Méthotrexate (méthotrexate) comprimé 2,5 mg : {unités} comprimés ({mg} mg) en une seule prise par semaine",
  doseMgM2: 10, prises: 1, dosageUnitaire: 2.5, arrondi: 1, doseMax: 25, conditions: [] };
test("Surface corporelle de Costeff : 10 kg = 0,47 m², 70 kg = 1,79 m²", () => {
  assert.equal(Number(M.surfaceCorporelle(10).toFixed(2)), 0.47);
  assert.equal(Number(M.surfaceCorporelle(70).toFixed(2)), 1.79);
  assert.equal(M.surfaceCorporelle(0), null);
  assert.equal(M.surfaceCorporelle(200), null);
});
test("Méthotrexate 10 mg/m² à 20 kg : 0,79 m², 7,9 mg, 3 comprimés (7,5 mg)", () => {
  const c = M.calculerDose(mtx, 20);
  assert.equal(Number(c.sc.toFixed(2)), 0.79);
  assert.equal(c.quantite, 3);
  assert.equal(M.genererTexteLigne(mtx, c), "Méthotrexate (méthotrexate) comprimé 2,5 mg : 3 comprimés (7,5 mg) en une seule prise par semaine");
});
test("Dose mg/m² plafonnée par Dose max", () => {
  const c = M.calculerDose(Object.assign({}, mtx, { doseMgM2: 20 }), 70);
  assert.ok(c.plafonne);
  assert.equal(c.mgFinal, 25);
});
test("Dose mg/m² prioritaire sur Dose mg/kg/jour, description du calcul en m²", () => {
  const l = Object.assign({}, mtx, { doseMgKg: 5 });
  const c = M.calculerDose(l, 20);
  assert.equal(c.quantite, 3);
  assert.match(M.descriptionCalcul(l, c, 20), /surface corporelle 0,79 m² \(Costeff\) × 10 mg\/m²/);
});
test("Alerte d'information pour une dose à la surface corporelle", () => {
  const r = M.construireOrdonnance([mtx], 20, {});
  assert.ok(r.alertes.some((a) => a.niveau === "info" && /surface corporelle \(0,79 m²/.test(a.texte)));
});
test("Préparation magistrale au poids : dose en mg dans la composition", () => {
  const pmr = { id: "pmr-acitretine", nom: "Acitrétine PMR", famille: "6. Traitements systémiques", magistrale: true,
    ligne: "Préparation magistrale (acitrétine {mg} mg, excipient qsp 1 gélule) gélule : 1 gélule par jour au cours du repas",
    doseMgKg: 1, prises: 1, arrondi: 1, doseMax: 35, conditions: [] };
  const r = M.construireOrdonnance([pmr], 12, {});
  assert.match(r.texte, /- Préparation magistrale \(gélule\) :\n  \* Acitrétine 12 mg\n  \* Excipient qsp 1 gélule\n  1 gélule par jour au cours du repas/);
  assert.equal(M.construireOrdonnance([pmr], 50, {}).texte.includes("Acitrétine 35 mg"), true);
});

test("Export : une ligne dosée en mg/m² n'est pas signalée comme incomplète", () => {
  const avert = controler([{ nom: "MTX", ligne: "MTX : {mg} mg", doseMgM2: 10, prises: 1, famille: "6. Traitements systémiques" }]);
  assert.deepEqual(avert, []);
});

// ---------- Calcul au poids ----------
test("Clamoxyl 12 kg : 300 mg par prise, 6 mL", () => {
  assert.match(ligne("clamoxyl", 12), /: 6 mL \(300 mg\) par prise/);
});
test("Clamoxyl 50 kg : plafonné à 1000 mg par prise (2000 mg/j en 2 prises)", () => {
  const c = M.calculerDose(L("clamoxyl"), 50);
  assert.equal(c.plafonne, true);
  assert.equal(c.mgFinal, 1000);
  assert.match(ligne("clamoxyl", 50), /: 20 mL \(1000 mg\)/);
});
test("Hémangiol 4,2 kg : 0,6 mL (2,25 mg), pas de 0,1 mL", () => {
  assert.match(ligne("hemangiol", 4.2), /: 0,6 mL \(2,25 mg\) par prise/);
});
test("Doxycycline 30 kg : 0,5 comprimé, écart signalé", () => {
  assert.match(ligne("doxy", 30), /: 0,5 comprimé \(50 mg\)/);
  const r = M.construireOrdonnance([L("doxy")], 30);
  assert.ok(r.alertes.some((a) => /s'écarte de 17 %/.test(a.texte)), "alerte d'écart attendue");
});
test("Solupred 20 kg : 4 comprimés (accord au pluriel)", () => {
  assert.match(ligne("solupred", 20), /: 4 comprimés \(20 mg\)/);
});
test("Solupred 7 kg : 1 comprimé (accord au singulier)", () => {
  assert.match(ligne("solupred", 7), /: 1 comprimé \(5 mg\)/);
});
test("Solupred 1 kg : dose sous le pas de mesure, minimum retenu et signalé", () => {
  const c = M.calculerDose(L("solupred"), 1);
  assert.equal(c.auMinimum, true);
  assert.equal(c.quantite, 1);
});
test("Enbrel 25 kg : 20 mg (ligne en mg seuls)", () => {
  assert.match(ligne("enbrel", 25), /^Enbrel \(étanercept\) solution injectable : 20 mg en injection/);
});
test("Enbrel 80 kg : plafonné à 50 mg", () => {
  assert.match(ligne("enbrel", 80), /: 50 mg en injection/);
});
test("Arrondi qui dépasserait la dose max : redescendu d'un pas", () => {
  const l = Object.assign({}, L("topalgic"), { doseMax: 99 });
  const c = M.calculerDose(l, 60); // 30 mg par prise, plafond 24,75 mg -> 9,9 gouttes -> 10 (25 mg > 24,75) -> 9 gouttes
  assert.equal(c.quantite, 9);
});
test("Égalité entre deux pas : arrondi vers le bas (Topalgic 12,5 kg = 2,5 gouttes)", () => {
  assert.match(ligne("topalgic", 12.5), /: 2 gouttes \(5 mg\)/);
});
test("Écart supérieur à 25 % : erreur (Doxy 12,5 kg)", () => {
  const r = M.construireOrdonnance([L("doxy")], 12.5);
  assert.ok(r.alertes.some((a) => a.niveau === "erreur" && /Forme ou dosage inadapté/.test(a.texte)));
});
test("Morphine 12,5 kg : 2,5 mg = 0,125 mL égalité, arrondi à 0,1 mL (2 mg)", () => {
  assert.match(ligne("morphine", 12.5), /: 0,1 mL \(2 mg\)/);
});
test("Sans poids : marqueurs remplacés par ?", () => {
  assert.match(ligne("clamoxyl", null), /: \? mL \(\? mg\)/);
  const r = M.construireOrdonnance([L("clamoxyl")], null);
  assert.ok(r.alertes.some((a) => a.niveau === "erreur" && /Poids requis/.test(a.texte)));
});
test("Poids aberrant : aucun calcul", () => {
  assert.equal(M.calculerDose(L("clamoxyl"), 400).ok, false);
  assert.equal(M.calculerDose(L("clamoxyl"), 0.2).ok, false);
});
test("Ligne non calculée : texte inchangé", () => {
  assert.equal(ligne("doliprane", 15), L("doliprane").ligne);
});
test("Saisie du poids avec virgule", () => {
  assert.equal(M.lirePoids("12,5"), 12.5);
  assert.equal(M.lirePoids(""), null);
});

// ---------- Ordre des lignes ----------
test("Ordre : dermocorticoïdes corps avant visage, puis familles 2 à 7", () => {
  const sel = ["doliprane", "protopic", "pmr", "nerisone-visage", "nerisone-corps", "clamoxyl", "mupirocine"].map(L);
  const r = M.construireOrdonnance(sel, 15, { mentions: false, separerExceptions: false, equivalentDC: false });
  const ordre = r.texte.split("\n").map((t) => t.split(" ").slice(0, 2).join(" "));
  assert.deepEqual(ordre, ["- Nérisone", "- Protopic", "- Mupiderm", "- Préparation", "Prescription à", "- Clamoxyl", "- Doliprane"]);
  assert.match(r.texte.split("\n")[0], /corps, pendant 7 jours ; 1 application par jour, sur les lésions du visage/);
});
test("Puissance décroissante à zone égale", () => {
  const sel = ["locapred-corps", "nerisone-corps"].map(L);
  const r = M.construireOrdonnance(sel, null);
  assert.match(r.texte.split("\n")[0], /^- Nérisone/);
});

// ---------- Mentions ----------
test("Mention PMR sous la dernière préparation d'un groupe consécutif", () => {
  const r = M.construireOrdonnance([L("pmr"), L("pmr2")], null);
  const lignes = r.texte.split("\n");
  assert.equal(lignes.length, 3);
  assert.equal(lignes[2], M.MENTION_PMR);
});
test("Mention compassionnelle avec apostrophes officielles", () => {
  const r = M.construireOrdonnance([L("protopic")], null);
  assert.equal(r.texte.split("\n")[1], "Prescription au titre d'un accès compassionnel en dehors du cadre d'une autorisation de mise sur le marché");
});
test("Mentions désactivées : absentes du texte et alerte bloquante", () => {
  const r = M.construireOrdonnance([L("protopic")], null, { mentions: false });
  assert.equal(r.texte.split("\n").length, 1);
  assert.ok(r.alertes.some((a) => a.niveau === "erreur" && /Mentions réglementaires désactivées/.test(a.texte)));
});
test("Médicament d'exception séparé dans un second bloc", () => {
  const r = M.construireOrdonnance([L("dupixent"), L("nerisone-corps")], null);
  assert.ok(!/Dupixent/.test(r.texte));
  assert.match(r.texteException, /^- Dupixent/);
  assert.ok(r.alertes.some((a) => /médicament d'exception/.test(a.texte)));
});
test("Médicament d'exception seul : un seul bloc", () => {
  const r = M.construireOrdonnance([L("dupixent")], null);
  assert.match(r.texte, /^- Dupixent/);
  assert.equal(r.texteException, "");
});

test("Chaque médicament commence par un tiret, les mentions non", () => {
  const r = M.construireOrdonnance([L("protopic"), L("pmr")], null);
  const lignes = r.texte.split("\n");
  for (const t of lignes) {
    const estMention = t === M.MENTION_PMR || /^Prescription au titre/.test(t);
    assert.equal(t.startsWith("- "), !estMention, t);
  }
});

// ---------- Conseils ----------
const dans = (id, p) => Object.assign({}, L(id), { contexte: p });
test("Conseils : regroupés en fin d'ordonnance sous un titre, avec tiret", () => {
  const r = M.construireOrdonnance([L("conseil-toilette"), L("nerisone-corps"), L("conseil-soleil")], null);
  const blocs = r.texte.split("\n\n");
  assert.equal(blocs.length, 2);
  assert.match(blocs[0], /^- Nérisone/);
  assert.equal(blocs[1].split("\n")[0], M.TITRE_CONSEILS);
  assert.ok(blocs[1].split("\n").slice(1).every((t) => t.startsWith("- ")));
});
test("Conseils seuls : pas de bloc médicament vide", () => {
  const r = M.construireOrdonnance([L("conseil-toilette")], null);
  assert.equal(r.texte, M.TITRE_CONSEILS + "\n- Toilette courte à l'eau tiède");
});
test("Conseils : jamais dans le bloc des médicaments d'exception", () => {
  const r = M.construireOrdonnance([L("dupixent"), L("nerisone-corps"), L("conseil-toilette")], null);
  assert.ok(!/Toilette/.test(r.texteException));
  assert.match(r.texte, /Toilette/);
});

// ---------- AMM selon l'indication ----------
test("AMM dans l'indication choisie : pas de mention", () => {
  const r = M.construireOrdonnance([dans("gel-indication", "Acné")], null);
  assert.equal(r.texte.split("\n").length, 1);
  assert.equal(M.ammDansContexte(dans("gel-indication", "Acné")).libelle, "AMM dans cette indication");
});
test("Hors de l'indication d'AMM, option activée : mention hors AMM ajoutée et alerte", () => {
  const r = M.construireOrdonnance([dans("gel-indication", "Rosacée")], null, { mentionHorsAMM: true });
  assert.equal(r.texte.split("\n")[1], M.MENTION_HORS_AMM);
  assert.ok(r.alertes.some((a) => /Hors AMM dans l'indication choisie : Gel fictif \(test d'indication\) \(Rosacée\)/.test(a.texte)));
});
test("Hors AMM par défaut : mention non écrite, vignette et alerte de rappel légal", () => {
  const r = M.construireOrdonnance([dans("gel-indication", "Rosacée")], null);
  assert.ok(!r.texte.includes(M.MENTION_HORS_AMM));
  assert.equal(M.ammDansContexte(dans("gel-indication", "Rosacée")).libelle, "Hors AMM dans cette indication");
  assert.ok(r.alertes.some((a) => a.niveau === "attention" && /L\. 5121-12-1/.test(a.texte) && /Gel fictif/.test(a.texte)));
  assert.ok(!r.alertes.some((a) => /Mentions réglementaires désactivées/.test(a.texte)));
});
test("Hors AMM par défaut : les autres mentions restent écrites", () => {
  const r = M.construireOrdonnance([L("protopic")], null);
  assert.equal(r.texte.split("\n")[1], "Prescription au titre d'un accès compassionnel en dehors du cadre d'une autorisation de mise sur le marché");
});
test("Hors de l'indication d'AMM, mentions désactivées : alerte bloquante", () => {
  const r = M.construireOrdonnance([dans("gel-indication", "Rosacée")], null, { mentions: false, mentionHorsAMM: true });
  assert.ok(r.alertes.some((a) => a.niveau === "erreur" && /Mentions réglementaires désactivées/.test(a.texte)));
});
test("AMM selon l'indication sans indications renseignées : à vérifier", () => {
  const a = M.ammDansContexte(dans("creme-indication", "Rosacée"));
  assert.equal(a.aVerifier, true);
  assert.equal(a.libelle, "AMM à vérifier pour Rosacée");
  const r = M.construireOrdonnance([dans("creme-indication", "Rosacée")], null);
  assert.ok(r.alertes.some((a) => /AMM selon l'indication, à vérifier/.test(a.texte)));
  assert.equal(r.texte.split("\n").length, 1);
});
test("Sans pathologie choisie (ajout individuel) : pas de mention ajoutée", () => {
  const r = M.construireOrdonnance([L("gel-indication")], null);
  assert.equal(r.texte.split("\n").length, 1);
});

// ---------- Durée de l'ordonnance et nombre de tubes ----------
test("Durée globale : QSP placé après les médicaments, avant les conseils", () => {
  const r = M.construireOrdonnance([L("nerisone-corps"), L("conseil-toilette")], null, { duree: 3, equivalentDC: false });
  const lignes = r.texte.split("\n");
  assert.equal(lignes[1], "QSP 3 mois");
  assert.equal(lignes[3], M.TITRE_CONSEILS);
});
test("Durée globale : aussi dans le bloc des médicaments d'exception", () => {
  const r = M.construireOrdonnance([L("dupixent"), L("nerisone-corps")], null, { duree: 6 });
  assert.match(r.texteException, /\nQSP 6 mois$/);
  assert.match(r.texte, /\nQSP 6 mois$/);
});
test("Durée non précisée : aucune ligne QSP", () => {
  const r = M.construireOrdonnance([L("nerisone-corps")], null);
  assert.ok(!/QSP/.test(r.texte));
});
test("Durée lue dans le texte de la ligne", () => {
  assert.equal(M.dureeLigneJours(L("protopic")), 120);
  assert.equal(M.dureeLigneJours(L("enbrel")), 365);
  assert.equal(M.dureeLigneJours(L("doliprane")), null);
  const renouvelee = Object.assign({}, L("pmr"), { ligne: "Préparation : 1 application par jour pendant 30 jours, à renouveler 5 fois" });
  assert.equal(M.dureeLigneJours(renouvelee), 180);
});
test("Ligne plus longue que la durée de l'ordonnance : alerte", () => {
  const r = M.construireOrdonnance([L("protopic")], null, { duree: 3 });
  assert.ok(r.alertes.some((a) => /Durée écrite dans la ligne supérieure .*Protopic/.test(a.texte)));
  const r2 = M.construireOrdonnance([L("protopic")], null, { duree: 6 });
  assert.ok(!r2.alertes.some((a) => /Durée écrite dans la ligne/.test(a.texte)));
});
test("Stupéfiants : la durée globale ne s'applique pas", () => {
  const r = M.construireOrdonnance([L("morphine")], 15, { duree: 3 });
  assert.ok(r.alertes.some((a) => /Stupéfiants : durée maximale de 7 à 28 jours/.test(a.texte)));
});
test("Isotrétinoïne : alerte au-delà de 1 mois", () => {
  assert.ok(M.construireOrdonnance([L("isotretinoine")], null, { duree: 3 }).alertes.some((a) => /Isotrétinoïne .* limitée à 1 mois/.test(a.texte)));
  assert.ok(!M.construireOrdonnance([L("isotretinoine")], null, { duree: 1 }).alertes.some((a) => /Isotrétinoïne/.test(a.texte)));
});
test("Dermocorticoïdes : nombre de tubes accordé ajouté en fin de ligne", () => {
  const un = M.construireOrdonnance([L("nerisone-corps")], null, { tubes: { [M.cleProduit(L("nerisone-corps"))]: 1 }, equivalentDC: false });
  assert.match(un.texte, /pendant 7 jours \(1 tube par mois\)$/);
  const deux = M.construireOrdonnance([L("nerisone-corps")], null, { tubes: { [M.cleProduit(L("nerisone-corps"))]: 2 }, equivalentDC: false });
  assert.match(deux.texte, /\(2 tubes par mois\)$/);
});
test("Dermocorticoïde en lotion : flacons", () => {
  const r = M.construireOrdonnance([L("diprosone-lotion")], null, { tubes: { [M.cleProduit(L("diprosone-lotion"))]: 3 }, equivalentDC: false });
  assert.match(r.texte, /\(3 flacons par mois\)$/);
});
test("Dermocorticoïdes : gels Daivobet et Dermoval en flacons, autres formes en tubes", () => {
  const texte = (produit) => {
    const l = { id: "g", nom: "x", famille: "1. Dermocorticoïdes", molecule: "", pathologies: [], ligne: produit + " : 1 application par jour" };
    return M.construireOrdonnance([l], null, { tubes: { [M.cleProduit(l)]: 2 } }).texte;
  };
  assert.match(texte("Daivobet (calcipotriol, bétaméthasone dipropionate) gel"), /2 flacons par mois/);
  assert.match(texte("Dermoval (clobétasol propionate) gel 0,05%"), /2 flacons par mois/);
  assert.match(texte("Daivobet (calcipotriol, bétaméthasone dipropionate) pommade"), /2 tubes par mois/);
  assert.match(texte("Dermoval (clobétasol propionate) crème 0,05%"), /2 tubes par mois/);
});
test("Nombre de tubes : ignoré hors dermocorticoïdes, signalé si absent", () => {
  const r = M.construireOrdonnance([L("mupirocine"), L("locapred-corps")], null, { tubes: { [M.cleProduit(L("mupirocine"))]: 2 } });
  assert.ok(!/tube/.test(r.texte));
  assert.ok(r.alertes.some((a) => /Nombre de tubes par mois non précisé : Locapred/.test(a.texte)));
});
test("Dermocorticoïdes : tubes par mois sur la durée de l'ordonnance", () => {
  const k = M.cleProduit(L("nerisone-corps"));
  const fin = (o) => M.construireOrdonnance([L("nerisone-corps")], null, Object.assign({ equivalentDC: false }, o)).texte.split("\n")[0];
  assert.match(fin({ tubes: { [k]: 2 }, duree: 3 }), /\(2 tubes par mois pendant 3 mois, soit 6 tubes\)$/);
  assert.match(fin({ tubes: { [k]: 1 }, duree: 1 }), /\(1 tube pour 1 mois\)$/);
  assert.match(fin({ tubes: { [k]: 1 }, duree: 6 }), /\(1 tube par mois pendant 6 mois, soit 6 tubes\)$/);
  assert.match(fin({ tubes: { [k]: 2 } }), /\(2 tubes par mois\)$/);
  const sansMois = M.construireOrdonnance([L("nerisone-corps")], null, { tubes: { [k]: 2 } });
  assert.ok(sansMois.alertes.some((a) => a.niveau === "info" && /Durée de l'ordonnance non choisie/.test(a.texte)));
});

// ---------- Examens et soins ----------
const EX = [
  { id: "x1", nom: "Bilan JAK", type: "Biologie", ligne: "NFS", ordre: 2, medicaments: ["m1"] },
  { id: "x2", nom: "Écho", type: "Imagerie", ligne: "Échographie doppler", ordre: 1, medicaments: [] },
  { id: "x3", nom: "Bilan lipides", type: "Biologie", ligne: "Bilan lipidique", ordre: 1, medicaments: ["m1", "m2"] },
  { id: "x4", nom: "IDE", type: "Soins infirmiers", ligne: "Injection", medicaments: ["m2"] },
];
test("Examens : un bloc par type, dans l'ordre biologie, imagerie, soins infirmiers", () => {
  const b = M.construireExamens(EX);
  assert.deepEqual([...b.map((x) => x.type)], ["Biologie", "Imagerie", "Soins infirmiers"]);
  assert.equal(b[0].texte, "- Bilan lipidique\n- NFS");
  assert.equal(b[0].titre, "Ordonnance de biologie");
});
test("Bilans : analyses regroupées par logique médicale, en-tête conservé", () => {
  assert.deepEqual([...M.formaterBilan("Prélèvement sanguin à jeun : ASAT, ALAT, NFS-plaquettes, créatinine, bilan lipidique (cholestérol total, HDL, LDL, triglycérides), sérologies VHB (Ag HBs, Ac anti-HBs), VHC ; bêta-hCG chez l'adolescente, analyse inconnue")], [
    "Prélèvement sanguin à jeun :",
    "- Hématologie : NFS-plaquettes",
    "- Bilan hépatique : ASAT, ALAT",
    "- Fonction rénale et ionogramme : créatinine",
    "- Bilan métabolique : bilan lipidique (cholestérol total, HDL, LDL, triglycérides)",
    "- Sérologies : sérologies VHB (Ag HBs, Ac anti-HBs), VHC",
    "- Test de grossesse : bêta-hCG chez l'adolescente",
    "- analyse inconnue",
  ]);
  assert.deepEqual([...M.formaterBilan("Sérologie de Lyme")], ["- Sérologie de Lyme"]);
  assert.deepEqual([...M.formaterBilan("Prélèvement sanguin : NFS, bilan hépatique (à 1 mois)")], ["Prélèvement sanguin :", "- Hématologie : NFS", "- Bilan hépatique (à 1 mois)"]);
});
test("Bilans : section avant le traitement, puis surveillance", () => {
  const b = M.construireExamens([
    { id: "s", nom: "Suivi", type: "Biologie", situation: "Suivi", ligne: "Prélèvement sanguin à 1 mois : NFS", ordre: 1 },
    { id: "a", nom: "Avant", type: "Biologie", situation: "Avant traitement", ligne: "Prélèvement sanguin : ASAT, NFS", ordre: 2 },
  ]);
  assert.equal(b[0].texte, "Bilan avant le traitement :\nPrélèvement sanguin :\n- Hématologie : NFS\n- Bilan hépatique : ASAT\n\nSurveillance pendant le traitement :\nPrélèvement sanguin à 1 mois :\n- Hématologie : NFS");
});
test("QuantiFERON : conditions de remboursement, alerte hors anti-TNF et anti-JAK", () => {
  const ex = (meds) => [{ id: "q", type: "Biologie", ligne: "Prélèvement sanguin : NFS, QuantiFERON", medicaments: meds }];
  const jak = { id: "j", nom: "Olumiant", molecule: "baricitinib" };
  const siro = { id: "s", nom: "Rapamune", molecule: "sirolimus" };
  assert.equal(M.alertesIGRA([{ id: "n", ligne: "NFS" }], [jak]).length, 0);
  const a = M.alertesIGRA(ex(["j"]), [jak]);
  assert.deepEqual([...a.map((x) => x.niveau)], ["info"]);
  assert.match(a[0].texte, /NABM 4103/);
  const b = M.alertesIGRA(ex(["s"]), [siro]);
  assert.ok(b.some((x) => x.niveau === "attention" && /Rapamune/.test(x.texte)));
});
test("Groupe de bilan : bouton complet, éléments seuls, un seul prélèvement, une seule alerte", () => {
  const G = "Bilan avant anti-JAK ou anti-TNF";
  const ex = [
    { id: "g1", nom: "NFS", type: "Biologie", situation: "Avant traitement", groupe: G, ligne: "Prélèvement sanguin : NFS-plaquettes", ordre: 1, medicaments: ["m"] },
    { id: "g2", nom: "Sérologies", type: "Biologie", situation: "Avant traitement", groupe: G, ligne: "Prélèvement sanguin : sérologies VHB, VHC", ordre: 2, medicaments: ["m"] },
    { id: "g3", nom: "Radio", type: "Imagerie", situation: "Avant traitement", groupe: G, ligne: "Radiographie de thorax", ordre: 3, medicaments: ["m"] },
    { id: "z", nom: "Seul", type: "Biologie", situation: "Suivi", ligne: "Prélèvement sanguin à 1 mois : NFS", ordre: 4, medicaments: ["m"] },
  ];
  const g = M.groupesExamens(ex);
  assert.equal(g.length, 1);
  assert.equal(g[0].nom, G);
  assert.equal(g[0].examens.length, 3);
  const bio = M.construireExamens(ex)[0].texte;
  assert.equal(bio, "Bilan avant le traitement :\nPrélèvement sanguin :\n- Hématologie : NFS-plaquettes\n- Sérologies : sérologies VHB, VHC\n\nSurveillance pendant le traitement :\nPrélèvement sanguin à 1 mois :\n- Hématologie : NFS");
  const a = M.alertesBilansProposes(ex, [{ id: "m", nom: "Olumiant" }], new Set());
  assert.equal(a.filter((x) => x.texte.includes(G)).length, 1);
  assert.equal(M.construireExamens([ex[1]])[0].texte, "Bilan avant le traitement :\nPrélèvement sanguin :\n- Sérologies : sérologies VHB, VHC");
});
test("Examens proposés : liés aux médicaments cochés, pas déjà choisis", () => {
  const r = M.examensProposes(EX, new Set(["m1"]), new Set(["x3"]));
  assert.deepEqual([...r.map((x) => x.id)], ["x1"]);
  assert.equal(M.examensProposes(EX, new Set(), new Set()).length, 0);
});

// ---------- Un produit, une seule ligne ----------
test("Même produit en attaque et en entretien : une seule ligne, reliée par « puis »", () => {
  const attaque = Object.assign({}, L("nerisone-corps"), { id: "att", situation: "Traitement de base" });
  const entretien = Object.assign({}, L("nerisone-corps"), { id: "ent", situation: "Entretien",
    ligne: "Nérisone (diflucortolone valérate) crème : 1 application le samedi et le dimanche, pendant 3 mois", consignes: "Couche mince." });
  attaque.consignes = "Couche mince.";
  const r = M.construireOrdonnance([entretien, attaque], null, { tubes: { [M.cleProduit(attaque)]: 2 } });
  const lignes = r.texte.split("\n");
  assert.equal(lignes[0], "- Nérisone (diflucortolone valérate) crème : 1 application par jour, sur les lésions du corps, pendant 7 jours, puis 1 application le samedi et le dimanche, pendant 3 mois (2 tubes par mois)");
  assert.equal(lignes.filter((t) => /Couche mince/.test(t)).length, 1);
  assert.ok(!r.alertes.some((a) => /Même molécule/.test(a.texte)));
  assert.ok(r.alertes.some((a) => /regroupée en une seule ligne/.test(a.texte)));
  assert.ok(!r.alertes.some((a) => /Nombre de tubes par mois non précisé/.test(a.texte)));
});
test("Produits différents de même molécule : pas de regroupement, alerte conservée", () => {
  const r = M.construireOrdonnance([L("clamoxyl"), L("augmentin")], 15);
  assert.equal(r.texte.split("\n").filter((t) => t.startsWith("- ")).length, 2);
});
test("Préparations magistrales jamais regroupées", () => {
  assert.notEqual(M.cleProduit(L("pmr")), M.cleProduit(L("pmr2")));
});

// ---------- Équivalent de classe des dermocorticoïdes ----------
test("Dermocorticoïdes : mention d'équivalent de classe sous le dernier, avec la classe de chacun", () => {
  const r = M.construireOrdonnance([L("nerisone-corps"), L("locapred-corps"), L("mupirocine")], null, { equivalentDC: true });
  const lignes = r.texte.split("\n");
  const i = lignes.findIndex((t) => /^En cas d'indisponibilité/.test(t));
  assert.ok(i > 0, "mention absente");
  assert.equal(lignes.filter((t) => /^En cas d'indisponibilité/.test(t)).length, 1);
  assert.match(lignes[i - 1], /^- Locapred/);
  assert.match(lignes[i + 1], /^- Mupiderm/);
  assert.match(lignes[i], /même classe de puissance \(classe .+ pour Nérisone, classe .+ pour Locapred\) et de même forme galénique\.$/);
});
test("Dermocorticoïdes : mention absente par défaut, absente sans dermocorticoïde", () => {
  assert.ok(!/indisponibilité/.test(M.construireOrdonnance([L("nerisone-corps")], null).texte));
  assert.ok(!/indisponibilité/.test(M.construireOrdonnance([L("nerisone-corps")], null, { equivalentDC: false }).texte));
  assert.ok(!/indisponibilité/.test(M.construireOrdonnance([L("mupirocine")], null, { equivalentDC: true }).texte));
});

// ---------- Alertes ----------
test("Doublon de molécule signalé (amoxicilline)", () => {
  const r = M.construireOrdonnance([L("clamoxyl"), L("augmentin")], 15);
  assert.ok(r.alertes.some((a) => /Même molécule \(amoxicilline\)/.test(a.texte)));
});
test("Ordonnance sécurisée signalée", () => {
  const r = M.construireOrdonnance([L("morphine")], 15);
  assert.ok(r.alertes.some((a) => /Ordonnance sécurisée requise/.test(a.texte)));
});
test("Filtre d'âge", () => {
  assert.equal(M.filtrerAge(L("protopic"), "Nourrisson"), false);
  assert.equal(M.filtrerAge(L("doliprane"), "Nourrisson"), true);
  assert.equal(M.filtrerAge(L("protopic"), ""), true);
});
test("Le texte copié ne contient ni tiret long ni marqueur résiduel", () => {
  const r = M.construireOrdonnance(fixture, 15);
  assert.ok(!/\u2014/.test(r.texte + r.texteException), "tiret long trouvé");
  assert.ok(!/\{(mL|mg|unités)\}/.test(r.texte + r.texteException), "marqueur non remplacé");
});

// ---------- Pathologies et synonymes ----------
const referentiel = [
  { nom: "Hidradénite suppurée", synonymes: ["maladie de Verneuil", "acné inversa"] },
  { nom: "Intertrigo", synonymes: ["macération des plis"] },
  { nom: "Intertrigo candidosique", synonymes: ["candidose des plis"] },
  { nom: "Candidose du siège", synonymes: ["intertrigo candidosique", "candidose des plis"] },
  { nom: "Dermite séborrhéique de l'enfant", synonymes: ["croûtes de lait"] },
];
const lignesRef = [
  { id: "a", pathologies: ["Hidradénite suppurée"] },
  { id: "b", pathologies: ["Candidose du siège", "Dermite séborrhéique de l enfant"] },
];
const indexRef = M.indexPathologies(lignesRef, referentiel);
test("Index : pathologies sans ligne incluses, noms rapprochés malgré l'apostrophe", () => {
  assert.equal(indexRef.length, 5);
  assert.equal(indexRef.find((e) => e.nom === "Intertrigo").n, 0);
  assert.equal(indexRef.find((e) => e.nom === "Dermite séborrhéique de l'enfant").n, 1);
});
test("Recherche par synonyme : verneuil retrouve l'hidradénite suppurée", () => {
  const r = M.rechercherPathologies(indexRef, "verneuil", []);
  assert.equal(r[0].nom, "Hidradénite suppurée");
  assert.equal(r[0].via, "maladie de Verneuil");
});
test("Recherche : le nom passe avant le synonyme, pathologie choisie exclue", () => {
  const r = M.rechercherPathologies(indexRef, "intertrigo", []);
  assert.deepEqual(Array.from(r, (x) => x.nom).slice(0, 3), ["Intertrigo", "Intertrigo candidosique", "Candidose du siège"]);
  assert.ok(!M.rechercherPathologies(indexRef, "intertrigo", ["Intertrigo"]).some((x) => x.nom === "Intertrigo"));
});
test("Recherche sans accent ni casse", () => {
  assert.equal(M.rechercherPathologies(indexRef, "CROUTES DE LAIT", [])[0].nom, "Dermite séborrhéique de l'enfant");
});
test("Indications AMM : nom avec ou sans apostrophe reconnu", () => {
  assert.ok(M.memeNom("Dermite séborrhéique de l enfant", "Dermite séborrhéique de l'enfant"));
  const l = Object.assign({}, L("clamoxyl"), { statutAMM: "AMM", indicationsAMM: ["Dermite séborrhéique de l enfant"], contexte: "Dermite séborrhéique de l'enfant" });
  assert.equal(M.ammDansContexte(l).horsIndication, false);
});

// ---------- Précautions, lignes liées, conseils détaillés ----------
test("Précautions insérées sous la ligne, après la mention, et désactivables avec alerte", () => {
  const l = Object.assign({}, L("protopic"), { consignes: "Éviter le soleil." });
  const lignes = M.construireOrdonnance([l], null).texte.split("\n");
  assert.match(lignes[1], /^Prescription au titre d'un accès compassionnel/);
  assert.equal(lignes[2], M.PREFIXE_CONSIGNES + "Éviter le soleil.");
  const sans = M.construireOrdonnance([l], null, { consignes: false });
  assert.ok(!sans.texte.includes("Précautions"));
  assert.ok(sans.alertes.some((a) => /Précautions de prise désactivées/.test(a.texte)));
});
test("Précautions : jamais de tiret en tête (ce n'est pas un médicament)", () => {
  const l = Object.assign({}, L("doliprane"), { consignes: "Ne pas dépasser 4 prises par jour." });
  const lignes = M.construireOrdonnance([l], null).texte.split("\n");
  assert.ok(lignes[0].startsWith("- ") && !lignes[1].startsWith("- "));
});
test("Lignes liées : index symétrique et alerte si la ligne liée manque", () => {
  const a = { id: "a", nom: "Différine alternance", ligne: "x", famille: "4.", liees: ["b"] };
  const b = { id: "b", nom: "Cutacnyl alternance", ligne: "y", famille: "3.", liees: [] };
  const idx = M.indexLiees([a, b]);
  assert.ok(idx.get("b").has("a") && idx.get("a").has("b"));
  const r = M.construireOrdonnance([a], null, { nomsParId: new Map([["b", "Cutacnyl alternance"]]) });
  assert.ok(r.alertes.some((x) => /à prescrire avec Cutacnyl alternance/.test(x.texte)));
  assert.ok(!M.construireOrdonnance([a, b], null).alertes.some((x) => /à prescrire avec/.test(x.texte)));
});
test("Fiches conseils : une fiche par pathologie choisie qui en a", () => {
  const idx = M.indexPathologies([], [
    { nom: "Acné", synonymes: [], conseilsDetailles: "- Conseil 1\n- Conseil 2" },
    { nom: "Gale", synonymes: [] },
  ]);
  const f = M.fichesConseils(["Acné", "Gale"], idx);
  assert.equal(f.length, 1);
  assert.equal(f[0].nom, "Acné");
  assert.deepEqual([...f[0].consignes], ["Conseil 1", "Conseil 2"]);
  assert.equal(M.fichesConseils(["Gale"], idx).length, 0);
});

// ---------- Texte modifié à la main ----------
test("Modification manuelle : une ligne ajoutée ensuite est reportée à sa place", () => {
  const avant = "- A : 1 fois\n- C : 3 fois";
  const apres = "- A : 1 fois\n- B : 2 fois\n- C : 3 fois";
  const modifie = "- A : 1 fois\n- C : 4 fois (modifié)";
  assert.equal(M.fusionnerEdition(avant, apres, modifie), "- A : 1 fois\n- B : 2 fois\n- C : 4 fois (modifié)");
});
test("Modification manuelle : une ligne retirée est supprimée, la ligne modifiée est gardée", () => {
  const avant = "- A : 1 fois\n- B : 2 fois\n- C : 3 fois";
  const apres = "- A : 1 fois\n- C : 3 fois";
  assert.equal(M.fusionnerEdition(avant, apres, "- A : 1 fois\n- B : 2 fois\n- C : 3 fois, le soir"), "- A : 1 fois\n- C : 3 fois, le soir");
});
test("Modification manuelle : ajout en tête si rien ne précède", () => {
  assert.equal(M.fusionnerEdition("- B", "- A\n- B", "- B modifié"), "- A\n- B modifié");
});
test("Modification manuelle : ajout après la seule ligne, elle-même modifiée", () => {
  assert.equal(M.fusionnerEdition("- A", "- A\n- B\n- C", "- A modifié"), "- A modifié\n- B\n- C");
});

// ---------- Préparations magistrales ----------
test("Préparation magistrale : nom, composition en liste puis posologie", () => {
  assert.equal(M.formaterPreparation("Préparation magistrale (baclofène 1 g, lidocaïne HCl 5 g, Codexial Obase qsp 50 g) crème : 1 application 3 fois par jour"),
    "Préparation magistrale (crème) :\n  * Baclofène 1 g\n  * Lidocaïne HCl 5 g\n  * Codexial Obase qsp 50 g\n  1 application 3 fois par jour");
});
test("Préparation magistrale : décimales conservées, autre nom en tête", () => {
  assert.equal(M.formaterPreparation("Émollient (glycérolé d'amidon 35 g, cold cream fluide qsp 300 mL) préparation magistrale : 2 applications par jour"),
    "Préparation magistrale (émollient) :\n  * Glycérolé d'amidon 35 g\n  * Cold cream fluide qsp 300 mL\n  2 applications par jour");
  assert.match(M.formaterPreparation("Préparation magistrale (acide salicylique 2,5 g, vaseline qsp 50 g) pommade : x"), /\* Acide salicylique 2,5 g\n/);
});
test("Préparation magistrale non reconnue : texte inchangé, mention PMR conservée", () => {
  const r = M.construireOrdonnance([L("pmr")], null);
  assert.match(r.texte, /^- Préparation magistrale : substance A/);
  assert.equal(r.texte.split("\n").pop(), M.MENTION_PMR);
});
test("Bilan et conditions de remboursement : alertes regroupées", () => {
  const a = Object.assign({}, L("dupixent"), { id: "a", nom: "Bio A", bilan: "Vaccins à jour.", conditionsRemboursement: "DA sévère." });
  const b = Object.assign({}, L("dupixent"), { id: "b", nom: "Bio B", molecule: "autre", bilan: "Vaccins à jour." });
  const r = M.construireOrdonnance([a, b], null);
  assert.ok(r.alertes.some((x) => x.texte === "Bilan et suivi (Bio A ; Bio B) : Vaccins à jour."));
  assert.ok(r.alertes.some((x) => x.texte === "Conditions de remboursement (Bio A) : DA sévère."));
  assert.ok(!/Vaccins/.test(r.texte));
});

// ---------- Script d'export ----------
const pageNotion = {
  id: "42319207-651b-81aa-bbbb-000000000001",
  properties: {
    "Nom": { type: "title", title: [{ plain_text: "Test" }, { plain_text: " ligne" }] },
    "Ligne d'ordonnance": { type: "rich_text", rich_text: [{ plain_text: "X (x) sirop 10 mg/mL : {mL} mL ({mg} mg) par prise, 2 fois par jour pendant 5 jours" }] },
    "Molécule": { type: "rich_text", rich_text: [] },
    "Pathologies": { type: "multi_select", multi_select: [{ name: "Gale" }] },
    "Famille": { type: "select", select: { name: "6. Traitements systémiques" } },
    "Préparation magistrale": { type: "checkbox", checkbox: false },
    "Dose mg/kg/jour": { type: "number", number: 10 },
    "Dose mg/m²/jour": { type: "number", number: null },
    "Prises par jour": { type: "number", number: 2 },
    "Concentration mg/mL": { type: "number", number: 10 },
    "Conditions de prescription": { type: "multi_select", multi_select: [] },
    "Mention obligatoire": { type: "select", select: null },
  },
};
test("Export : conversion d'une page Notion", () => {
  const l = convertirPage(pageNotion);
  assert.equal(l.id, "42319207651b81aabbbb000000000001");
  assert.equal(l.nom, "Test ligne");
  assert.equal(l.molecule, null);
  assert.deepEqual(l.pathologies, ["Gale"]);
  assert.equal(l.doseMgKg, 10);
  assert.equal(l.doseMgM2, null);
  assert.equal(l.injIntervalle, null);
  assert.equal(l.mention, null);
  assert.deepEqual(l.ages, []);
  assert.equal(l.magistrale, false);
  assert.deepEqual(l.indicationsAMM, []);
  assert.equal(l.ageAMM, null);
});
test("Export : âge et indications d'AMM", () => {
  const page = structuredClone(pageNotion);
  page.properties["Âge AMM"] = { type: "rich_text", rich_text: [{ plain_text: "dès 6 mois" }] };
  page.properties["Indications AMM"] = { type: "multi_select", multi_select: [{ name: "Gale" }] };
  const l = convertirPage(page);
  assert.equal(l.ageAMM, "dès 6 mois");
  assert.deepEqual(l.indicationsAMM, ["Gale"]);
});
test("Export : pathologies par relation, avec repli sur l'ancien champ", () => {
  const page = structuredClone(pageNotion);
  page.properties["Pathologies (ancien)"] = page.properties["Pathologies"];
  page.properties["Pathologies"] = { id: "abc", type: "relation", relation: [{ id: "4241-0001" }, { id: "4241-0002" }], has_more: false };
  const noms = new Map([["42410001", "Gale"], ["42410002", "Prurit chronique"]]);
  assert.deepEqual(convertirPage(page, { nomsParId: noms }).pathologies, ["Gale", "Prurit chronique"]);
  assert.deepEqual(convertirPage(page, { nomsParId: noms, idsComplets: ["42410002"] }).pathologies, ["Prurit chronique"]);
  assert.deepEqual(convertirPage(page).pathologies, ["Gale"], "sans référentiel : ancien champ");
});
test("Export : conversion d'une pathologie et de ses synonymes", () => {
  const p = convertirPathologie({ id: "4241-00ab", properties: {
    "Nom": { type: "title", title: [{ plain_text: "Hidradénite suppurée" }] },
    "Synonymes": { type: "rich_text", rich_text: [{ plain_text: "maladie de Verneuil; acné inversa ;" }] },
    "Catégories": { type: "multi_select", multi_select: [{ name: "Dermatologie" }] },
    "Sous-catégorie": { type: "select", select: { name: "Acné et annexes" } },
  } });
  assert.deepEqual(p, { id: "424100ab", nom: "Hidradénite suppurée", synonymes: ["maladie de Verneuil", "acné inversa"], categories: ["Dermatologie"], sousCategorie: "Acné et annexes", conseilsDetailles: null });
});
test("Export : consignes, lignes liées et conseils détaillés", () => {
  const page = structuredClone(pageNotion);
  page.properties["Consignes de prise"] = { type: "rich_text", rich_text: [{ plain_text: "À prendre au repas." }] };
  page.properties["Lignes liées"] = { type: "relation", relation: [{ id: "4231-00aa" }] };
  const l = convertirPage(page);
  assert.equal(l.consignes, "À prendre au repas.");
  assert.deepEqual(l.liees, ["423100aa"]);
  assert.deepEqual(convertirPage(pageNotion).liees, []);
  page.properties["Bilan et suivi"] = { type: "rich_text", rich_text: [{ plain_text: "NFS." }] };
  page.properties["Conditions de remboursement"] = { type: "rich_text", rich_text: [{ plain_text: "DA sévère." }] };
  const l2 = convertirPage(page);
  assert.equal(l2.bilan, "NFS.");
  assert.equal(l2.conditionsRemboursement, "DA sévère.");
  assert.equal(texteMultiligne("- a<br />- b\n\n- c "), "- a\n- b\n- c");
});
test("Export : pack et examen", () => {
  const noms = new Map([["aa11", "Acné"]]);
  const pack = convertirPack({ id: "pk-1", properties: {
    "Nom": { type: "title", title: [{ plain_text: "Acné légère" }] },
    "Pathologie": { type: "relation", relation: [{ id: "aa-11" }] },
    "Lignes": { type: "relation", relation: [{ id: "l-1" }, { id: "l-2" }] },
    "Ordre": { type: "number", number: 1 },
    "Statut": { type: "select", select: { name: "À valider" } } } }, noms);
  assert.deepEqual(pack.pathologies, ["Acné"]);
  assert.deepEqual(pack.lignes, ["l1", "l2"]);
  assert.equal(convertirPack({ id: "p", properties: { "Nom": { type: "title", title: [{ plain_text: "Vide" }] } } }, noms), null);
  const ex = convertirExamen({ id: "ex-1", properties: {
    "Nom": { type: "title", title: [{ plain_text: "Bilan" }] },
    "Type": { type: "select", select: { name: "Biologie" } },
    "Ligne d'ordonnance": { type: "rich_text", rich_text: [{ plain_text: "NFS" }] },
    "Médicaments liés": { type: "relation", relation: [{ id: "m-1" }] } } }, noms);
  assert.equal(ex.type, "Biologie");
  assert.deepEqual(ex.medicaments, ["m1"]);
  const modele = convertirExamen({ id: "ex-2", properties: {
    "Nom": { type: "title", title: [{ plain_text: "Modèle" }] },
    "Ligne d'ordonnance": { type: "rich_text", rich_text: [{ plain_text: "Échographie de [localisation]" }] } } }, noms);
  assert.equal(modele, null);
});
test("Export : modèle non rempli ignoré", () => {
  const modele = structuredClone(pageNotion);
  modele.properties["Ligne d'ordonnance"].rich_text = [{ plain_text: "Préparation magistrale : [principe actif] 1 % : 1 application par jour" }];
  assert.equal(convertirPage(modele), null);
});
test("Export : contrôle des marqueurs sans paramètres", () => {
  const l = convertirPage(pageNotion);
  l.concentration = null;
  assert.ok(controler([l]).some((a) => /\{mL\} sans concentration/.test(a)));
});

// ---------- Choix de la galénique ----------
const dipro = { id: "dip", nom: "Diprosone crème, lésions du corps", famille: "1. Dermocorticoïdes", molecule: "bétaméthasone dipropionate",
  ligne: "Diprosone (bétaméthasone dipropionate) crème 0,05% : 1 application par jour, le soir", pathologies: [], statut: "Validée" };
test("Galénique : formes proposées, aucune pour un produit à forme unique ou à usage différent", () => {
  assert.equal(M.formesDisponibles(dipro).map((f) => f.libelle).join(), "Crème,Pommade,Lotion");
  for (const ligne of ["Tridésonit (désonide) crème 0,05% : 1 application", "Mycoster (ciclopirox) shampooing 1% : 1 shampooing",
    "Mycoster (ciclopirox) solution filmogène 8% : 1 application"]) assert.equal(M.formesDisponibles({ id: "x", ligne }).length, 0);
});
test("Galénique : seul le produit change, unité adaptée, alerte de vérification", () => {
  const l = M.appliquerForme(dipro, { [M.cleProduit(dipro)]: "Lotion" });
  assert.equal(l.ligne, "Diprosone (bétaméthasone dipropionate) lotion 0,05% : 1 application par jour, le soir");
  assert.equal(l.nom, "Diprosone lotion, lésions du corps");
  assert.match(dipro.ligne, /crème/);
  const r = M.construireOrdonnance([l], null, { tubes: { [M.cleProduit(l)]: 2 } });
  assert.match(r.texte, /lotion 0,05% : .*\(2 flacons par mois\)$/);
  assert.ok(r.alertes.some((a) => a.niveau === "attention" && /Diprosone lotion \(au lieu de Diprosone crème\)/.test(a.texte)));
});
test("Galénique : forme de la base ou choix absent, ligne inchangée et sans alerte", () => {
  assert.equal(M.appliquerForme(dipro, {}), dipro);
  assert.equal(M.appliquerForme(dipro, { [M.cleProduit(dipro)]: "Crème" }), dipro);
  assert.ok(!M.construireOrdonnance([dipro], null).alertes.some((a) => /Galénique/.test(a.texte)));
});
test("Galénique : attaque et entretien du même produit restent regroupés", () => {
  const e = Object.assign({}, dipro, { id: "dip2", situation: "Entretien", ligne: dipro.ligne.replace("1 application par jour, le soir", "2 fois par semaine") });
  const c = { [M.cleProduit(dipro)]: "Pommade" };
  const t = M.construireOrdonnance([M.appliquerForme(dipro, c), M.appliquerForme(e, c)], null).texte;
  assert.equal(t.match(/pommade/g).length, 1);
  assert.ok(!/crème/.test(t));
});

// ---------- Données publiées ----------
const donnees = JSON.parse(await readFile(new URL("data/medicaments.json", racine), "utf8"));
test("data/medicaments.json : lignes complètes", () => {
  assert.ok(Array.isArray(donnees.lignes) && donnees.lignes.length > 0, "aucune ligne");
  for (const l of donnees.lignes) {
    assert.ok(l.id && l.nom && l.ligne, "ligne incomplète : " + JSON.stringify(l).slice(0, 120));
    assert.ok(Array.isArray(l.pathologies), "pathologies non tableau : " + l.nom);
  }
});

// Avertissement non bloquant : un texte de produit modifié dans Notion fait disparaître les boutons de galénique.
const clesPubliees = new Set(donnees.lignes.map(M.cleProduit));
for (const g of M.FORMES_GALENIQUES) {
  if (!g.some((f) => clesPubliees.has(M.cleProduit({ id: "x", ligne: f.produit + " : x" })))) {
    console.warn("Galénique : aucune ligne de la base ne correspond à la gamme " + g[0].produit);
  }
}

if (echecs.length) {
  console.error(`${echecs.length} test(s) en échec sur ${n} :\n- ` + echecs.join("\n- "));
  process.exit(1);
}
console.log(`${n} tests réussis.`);
