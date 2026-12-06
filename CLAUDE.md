# Module d'ordonnance (Wikipediatrie)

Module HTML de prescription modulaire en pédiatrie (pratique française), publié par GitHub Pages et intégré dans la page Notion publique "Wikipediatrie" par un bloc Intégrer. Le clinicien choisit des pathologies, coche des lignes, saisit éventuellement le poids, puis copie une ordonnance finale.

## Langue et style

- Répondre en français, ton standard, sans émojis, formulation impersonnelle (pas de "tu" ni de "vous").
- Ne jamais utiliser le tiret long (U+2014), ni dans le code, ni dans les textes, ni dans les messages de commit.
- Signaler toute erreur ou incohérence médicale repérée (posologie, dose maximale, forme, concentration), sans la corriger silencieusement. Ne rien inventer.

## Architecture

| Fichier | Rôle |
|---|---|
| `index.html` | Le module complet : HTML, CSS et JS dans un seul fichier, aucune dépendance externe, aucune CDN. |
| `data/medicaments.json` | Copie de la base Notion "Médicaments". **Généré automatiquement, ne jamais le modifier à la main** : il est écrasé à chaque synchronisation. |
| `scripts/export-notion.mjs` | Lit la base Notion (API version 2025-09-03, endpoint data_sources) et écrit le JSON. |
| `.github/workflows/publier.yml` | À chaque push sur main, chaque nuit et à la demande : export Notion (si le secret `NOTION_TOKEN` existe), tests, puis publication sur GitHub Pages. |
| `scripts/verifier-bdpm.mjs` | Compare `data/medicaments.json` à la Base de données publique des médicaments (spécialité, commercialisation, molécule, forme et dosage, conditions de prescription, remboursement) et écrit `rapports/verification-bdpm.md`. Signale, ne corrige rien. Lancer : `node scripts/verifier-bdpm.mjs`. |
| `scripts/generer-fiches.mjs` | Génère un PDF par fiche conseils (`fiches/<nom>.pdf` et `fiches/index.json`) dans le site publié, avec Playwright, à chaque publication. Lancer : `node scripts/generer-fiches.mjs _site`. |
| `tests/run-tests.mjs` | Tests de la logique et de l'export. Un test en échec bloque la publication. |
| `tests/fixture.json` | Jeu de lignes de test (certaines fictives). |

Dans `index.html`, toute la logique métier (calculs, ordre, mentions, alertes) est entre les commentaires `// === LOGIQUE DEBUT ===` et `// === LOGIQUE FIN ===`, sans accès au DOM. Les tests extraient ce bloc : ne pas déplacer ces marqueurs et ne pas y mettre de code dépendant du navigateur.

## Données

- Source unique des lignes : la base Notion "Médicaments" (data source `42319207-651b-81d8-bb4a-000b186ddb80`). Référentiel des pathologies : la base Notion "Pathologies" (data source `42419207-651b-8177-a31b-000b098f9895`) : nom, synonymes séparés par des points-virgules, catégories, sous-catégorie. Les lignes y sont rattachées par la relation "Pathologies" de la base Médicaments. Pour modifier une ligne (posologie, tag, statut AMM), modifier Notion, puis lancer la synchronisation (onglet Actions, "Synchroniser et publier", "Run workflow").
- Une entrée par ligne d'ordonnance. Clés du JSON : id, nom, ligne, molecule, pathologies, famille, zone, puissance, situation, magistrale, ages, statut, aVerifier, doseMgKg, doseMgM2, prises, injIntervalle, injParAdministration, injAttaque, injDebutRegulier, concentration, dosageUnitaire, doseMax, arrondi, statutAMM, remboursement, conditions, mention, ageAMM, indicationsAMM, consignes, liees, bilan, conditionsRemboursement. Toute nouvelle propriété Notion doit être ajoutée dans `PROPRIETES` (script d'export) puis utilisée dans le module.
- "Âge AMM" (texte court, ex. "dès 6 mois") s'affiche en vignette. "Indications AMM" liste les pathologies couvertes par l'AMM : vide, le Statut AMM vaut pour toutes les pathologies taguées ; renseignée, une ligne cochée dans une pathologie absente de la liste est traitée comme hors AMM (vignette, alerte et mention hors AMM ajoutée sous la ligne). "AMM selon l indication" sans indications renseignées : alerte "à vérifier".
- Conseils : lignes de la famille "8. Conseils", texte court, sans statut AMM. Ils sont regroupés en fin d'ordonnance sous le titre "Conseils :", jamais dans le bloc des médicaments d'exception.
- Étiquette d'âge : toujours affichée sur une ligne de traitement ("AMM dès 6 mois", ou "Âge AMM ?" si "Âge AMM" est vide).
- Base Notion "Packs" (data source `42d19207-651b-81ae-8d95-000b8781e44c`) : nom, pathologie, stade, lignes, ordre, statut. Un bouton par pack dans le bloc de la pathologie coche toutes ses lignes (contexte de la pathologie). JSON : `packs`.
- Base Notion "Examens et soins" (data source `42d19207-651b-81a0-af35-000bfbc72cdb`) : type (Biologie, Imagerie, Soins infirmiers, Autre examen), ligne d'ordonnance, pathologies, médicaments liés, situation, statut. Cochés dans le bloc de la pathologie ou proposés quand un médicament lié est coché ; un bloc à copier par type (`construireExamens`), lignes précédées de "- ". JSON : `examens`. Bilans de surveillance : toute ligne qui a un "Bilan et suivi" doit avoir au moins une fiche Biologie (ou Imagerie, Autre examen) liée, avant traitement et suivi, d'après les fiches SFDP ; l'export signale les lignes sans fiche liée (`bilansSansExamen`) et le module affiche une alerte "attention" tant qu'un examen proposé (hors soins infirmiers) n'est pas ajouté (`alertesBilansProposes`).
- Base Notion "Corrections" (data source `42d19207-651b-812c-b51a-000bfdf0ab3e`) : propositions (vérification BDPM, articles) et signalements (formulaire "Signaler une erreur", bouton du module). Circuit : Décision "À examiner", le propriétaire passe à "Acceptée" ou "Refusée" ; Claude applique les propositions acceptées dans la base Médicaments, passe la fiche à "Appliquée" et, si "Valider la ligne" est coché, passe la ligne au statut "Validée". Non lue par l'export.
- Les packs et examens sont facultatifs à l'export : base illisible, les données précédentes sont conservées.
- Revue des traitements de base : vue "Revue des traitements de base" de la base Médicaments (Situation = Traitement de base, groupée par pathologie). Une ligne qui n'est pas un traitement de première intention passe en "Alternative", "Complication ou forme active" ou "Entretien" : le bouton "Cocher le traitement de base" coche toutes les lignes de traitement de base de la pathologie.
- Les lignes dont le texte contient des crochets `[...]` (modèle non rempli) sont ignorées à l'export.
- "Consignes de prise" (texte court, phrases à l'infinitif) : précautions à connaître par le patient (moment de prise par rapport aux repas, position, photoprotection, interactions, signes d'alerte). Insérées par défaut sous la ligne, après la mention réglementaire, préfixées par "Précautions : " (option désactivable, avec alerte).
- "Lignes liées" (relation de la base Médicaments vers elle-même) : lignes à prescrire ensemble (ex. alternance adapalène et peroxyde de benzoyle). Le module rend la relation symétrique (`indexLiees`) : cocher ou décocher une ligne coche ou décoche les lignes liées ; une ligne liée absente de la sélection déclenche une alerte.
- "Conseils détaillés" (base Pathologies, une consigne par ligne commençant par "- ") : fiches conseils à remettre aux parents. Le module n'en affiche pas le texte : un lien "Fiche PDF : <pathologie>" par pathologie choisie qui en a, vers le PDF généré à la publication (`fichierFiche`, liste lue dans `fiches/index.json`) ; sans PDF (en local ou si la génération a échoué), bouton "Imprimer : <pathologie>" et impression dans un cadre caché. Même mise en page dans les deux cas (`htmlFiche`). Les conseils courts de la famille 8 restent dans l'ordonnance.
- "Bilan et suivi" et "Conditions de remboursement" (texte, pour le prescripteur) : vignettes dans le détail de la ligne et alertes d'information regroupées par texte identique, jamais dans le texte copié.
- JSON : `pathologies` (id, nom, synonymes, categories, sousCategorie, conseilsDetailles) puis `lignes` ; dans chaque ligne, `pathologies` contient les noms. Si la base Pathologies est illisible (intégration non connectée), l'export se replie sur l'ancien champ multi-sélection "Pathologies (ancien)" ; si aucune ligne n'a de pathologie, l'export s'arrête sans écraser le fichier.
- Recherche : nom et synonymes, sans accents, casse, apostrophes ni tirets (`cleNom`). Les pathologies sans ligne apparaissent dans la recherche avec la mention "aucune ligne". Les noms de pathologie et les options "Indications AMM" sont comparés avec `memeNom` (ex. "l enfant" = "l'enfant").

## Règles de calcul au poids

- Marqueurs dans la ligne : `{mL}`, `{mg}`, `{unités}`.
- Dose par prise = poids x Dose mg/kg/jour / Prises par jour, plafonnée à Dose max / Prises.
- Dose à la surface corporelle : si "Dose mg/m²/jour" (`doseMgM2`) est remplie, elle prime sur Dose mg/kg/jour. Dose par prise = SC x Dose mg/m²/jour / Prises, SC estimée à partir du seul poids par la formule de Costeff, SC (m²) = (4 x poids + 7) / (poids + 90) (`surfaceCorporelle`). La SC est affichée sous le champ du poids et une alerte d'information la rappelle pour chaque ligne concernée. Doses hebdomadaires en mg/m² (méthotrexate) : Prises par jour = 1.
- Conversion : par Concentration mg/mL (formes buvables), sinon par Dosage unitaire mg (comprimés, gélules, gouttes), sinon en mg seuls. Arrondi au pas "Arrondi" (défaut 0,5 mL, 1 unité ou 1 mg). Égalité entre deux pas : arrondi vers le bas. Un arrondi ne doit jamais dépasser la dose maximale.
- `{mg}` affiche la dose réellement administrée après arrondi.
- Le nom qui suit `{unités}` (comprimé, gélule, capsule, sachet, goutte...) est accordé : pluriel à partir de 2.
- Alertes : poids absent ou hors bornes (0,5 à 150 kg), dose plafonnée, écart d'arrondi supérieur à 10 % (attention) ou à 25 % (erreur).
- Les doses hebdomadaires ou par injection sont saisies dans "Dose mg/kg/jour" avec Prises par jour = 1.
- Injections répétées et patchs anesthésiants : une ligne injectable au long cours porte son rythme dans Notion : "Injections : intervalle (jours)" (`injIntervalle`), "Injections par administration" (`injParAdministration`, vide = 1), "Injections d'attaque" (`injAttaque`, vide = 0) et "Rythme régulier dès le jour" (`injDebutRegulier`, vide = 0, J0 = première injection). Injections sur D jours = attaque + par administration x arrondi supérieur de (D - début) / intervalle (`nombreInjections`). D = durée de l'ordonnance (mois x 365/12, arrondi) si elle est choisie, sinon durée écrite dans la ligne (`joursTraitement`). Ligne Emlapatch (molécule lidocaïne et prilocaïne, texte contenant "pansement" ou "patch" et "injection", `estPatchInjection`) : un pansement par injection, total ajouté en fin de ligne ("(13 pansements)") et détaillé en alerte d'information ; durée inconnue : alerte "attention" et pas de nombre. Ligne injectable cochée sans patch : bouton "+ Patch anesthésiant (N pansements)" dans le bloc "Proposés avec les traitements cochés", qui coche la ligne Emlapatch dans le contexte de l'injectable. Injectables ponctuels (Epipen, Firazyr, Kenacort) : pas de rythme.
- Le poids n'est jamais inscrit dans le texte copié, et rien n'est stocké ni envoyé.

## Format et ordre de l'ordonnance

- Une ligne par médicament, précédée d'un tiret simple ("- "), texte repris tel quel de la base (format des règles du projet : `Nom commercial (molécule) galénique : posologie, X fois par jour pendant Y jours`).
- Un produit n'apparaît qu'une fois : les lignes cochées dont le texte avant " : " est identique (même spécialité, forme et dosage, ex. attaque et entretien d'un dermocorticoïde) forment une seule ligne (`regrouperProduits`, `texteGroupe`) : le produit, puis les posologies dans l'ordre des situations (traitement de base, forme active, entretien, alternative), reliées par ", puis " quand la situation change, sinon par " ; ". Mentions et précautions identiques écrites une seule fois. Alerte d'information "regroupée en une seule ligne" ; pas d'alerte de doublon de molécule entre lignes d'un même produit. Préparations magistrales et conseils jamais regroupés.
- Ordre : famille 1 à 8 (dermocorticoïdes, autres topiques anti-inflammatoires ou immunomodulateurs, topiques anti-infectieux, autres topiques spécifiques, émollients, systémiques, symptomatiques, conseils), puis zone (corps et membres, cuir chevelu, visage et plis, sans objet), puis puissance décroissante, puis nom.
- Préparation magistrale : ligne de la forme "Préparation magistrale (A 1 g, B qsp 50 g) pommade : posologie" présentée en "- Préparation magistrale (pommade) :", puis un composant par ligne ("  * "), puis la posologie (`formaterPreparation`) ; texte non reconnu laissé tel quel. La mention "Prescription à but thérapeutique en l'absence de spécialités équivalentes disponibles, renouvelable" est placée sous la dernière préparation d'un groupe consécutif.
- Mentions réglementaires (insérées par défaut sous la ligne, désactivables avec alerte) : les options Notion n'ont pas d'apostrophe, la table `MENTIONS_OFFICIELLES` donne le texte officiel. Hors AMM : "Prescription hors autorisation de mise sur le marché", **non écrite par défaut** (demande du propriétaire) : option "Écrire la mention hors AMM" dans Réglages (`mentionHorsAMM`, décochée), vignette "Hors AMM" toujours affichée dans la liste, et alerte "attention" rappelant l'obligation légale (art. L. 5121-12-1 du CSP) tant que la mention n'est pas écrite. Accès compassionnel : "Prescription au titre d'un accès compassionnel en dehors du cadre d'une autorisation de mise sur le marché". Indication non remboursable : "NR".
- Durée de l'ordonnance (boutons : non précisée, 1, 3, 6 ou 12 mois) : ligne "QSP X mois" sans tiret, après les médicaments de chaque bloc et avant les conseils. 12 mois au plus (listes I et II), délivrance par périodes d'un mois au plus. Alertes : durée écrite dans une ligne (renouvellements compris) supérieure à la durée choisie, stupéfiants (7 à 28 jours, durée globale non applicable), isotrétinoïne au-delà de 1 mois.
- Dermocorticoïdes (famille 1) : nombre de conditionnements choisi par boutons (1 à 5), un seul choix par produit (`cleProduit`), ajouté en fin de ligne entre parenthèses ("(2 tubes)"). Unité déduite de la forme : tube (crème, pommade, gel), flacon (lotion, shampooing, mousse, solution), boîte (emplâtre, pansement). Nombre non précisé : alerte d'information.
- Dermocorticoïdes, équivalent de classe : sous le dernier dermocorticoïde de chaque bloc, une mention sans tiret (`mentionEquivalentDC`) autorise la délivrance d'un dermocorticoïde de même classe de puissance et de même forme galénique en cas d'indisponibilité, avec la classe de chaque produit prescrit ("classe II pour Nérisone"). Option décochée par défaut (logique : `equivalentDC === true`).
- Médicaments d'exception : placés dans un second bloc à copier (formulaire spécifique), sauf si toute la sélection en relève.
- Statut AMM, remboursement et conditions de prescription sont affichés en badges et en alertes, hors du texte copié. Le statut AMM affiché dépend de la pathologie dans laquelle la ligne est cochée.
- Le texte de l'ordonnance est modifiable à la main avant la copie. Une modification est signalée (doses et mentions non contrôlées) et peut être annulée ("Rétablir le texte généré"). Un changement de sélection ensuite est reporté ligne à ligne (`fusionnerEdition`) : lignes ajoutées insérées à leur place, lignes retirées supprimées si elles n'ont pas été modifiées, lignes modifiées conservées.
- Options de l'ordonnance (mentions, précautions, médicaments d'exception, équivalent de classe) : boutons à loquet (case à cocher stylée, `role="switch"`), rangés dans un menu "Réglages" à ouvrir en tête de l'ordonnance (fermé par un clic extérieur ou Échap ; le bouton indique le nombre de réglages modifiés). Réglages par défaut : mentions oui, mention hors AMM non, précautions oui, exceptions séparées oui, équivalent de classe non.
- Mise en page : deux colonnes dès 760 px de large ; la colonne de l'ordonnance reste visible (position collante) et défile seule, sans avoir à descendre au bas de la liste. Plus étroit (colonnes empilées) : bouton flottant "Voir l'ordonnance (n)" tant que l'ordonnance n'est pas visible, et bouton "Retour aux traitements" en tête de l'ordonnance.
- Affichage des lignes : compact par défaut (nom seul, détail dans une fenêtre au survol ou au focus), bouton pour revenir à l'affichage détaillé.

## Contraintes de publication

- Le dépôt et la page sont publics : aucune donnée patient, aucun jeton, aucune clé API, aucune information personnelle du clinicien dans le dépôt.
- Le jeton Notion n'existe que dans le secret GitHub `NOTION_TOKEN`. Ne jamais le demander, l'afficher ni l'écrire dans un fichier.
- Compatible iframe Notion : largeur fluide, fond neutre, boutons d'au moins 42 px de haut, pas de boîte de dialogue `alert()`. La copie utilise l'API presse-papiers avec repli `execCommand`, puis sélection du texte.

## Branche

Commiter et pousser directement sur `main`, sans branche ni pull request (demande explicite du propriétaire du dépôt).

## Avant chaque commit

1. `node tests/run-tests.mjs` doit réussir. Ajouter un test pour toute nouvelle règle de calcul ou d'ordre.
2. Vérifier le rendu dans un navigateur si l'interface change (serveur local : `python3 -m http.server` puis http://localhost:8000).
3. Message de commit en français, court, sans tiret long.
