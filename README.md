# L’Arène Memorall

Quatre jeux, quatre niveaux, en solo ou en compétition en direct par QR code.

## Défi DSCG (`/dscg`)

Troisième édition hébergée par le même serveur : trois jeux pour réviser le DSCG (UE1 Gestion juridique, fiscale et sociale, UE2 Finance), chacun en quatre niveaux, en solo ou en compétition en direct.

- Adresse : `/dscg/` (lien direct d'un salon : `/dscg/#1234`).
- Page : `public/dscg/index.html`, autonome (polices et bibliothèques intégrées).
- Serveur : `src/dscg.js`. Routes `/dscg/api/…` et `/dscg/ws/<code>`, une salle `DscgSalon` par code de salon, records dans `DscgRecords`. Seul l'animateur pilote son salon, chaque joueur ne modifie que son propre score ; les salons inactifs s'effacent au bout de 24 heures.

## La Toile IMRT (`/toile`)

Deux jeux de mémoire par association pour le BTS IMRT, en compétition en direct par QR code.

- Le Relou : un mot de départ tiré au hasard, un mot d'IMRT à retenir ; chacun écrit une chaîne de liens, les cinq premières chaînes reçues passent au vote de la salle.
- Le Fil de l'araignée : des fiches d'anatomie et de biologie cellulaire, chacune avec ses liens, puis un QCM à pièges classé à la plus longue série de bonnes réponses. Aussi jouable seul (`/toile/?solo`).
- Quatre niveaux, Facile, Moyen, Difficile et Pro : chaque fiche et chaque mot à retenir porte un niveau (`l` de 0 à 3). Au Relou, le niveau règle aussi le nombre de liens permis et cache la définition en Pro ; au Fil, il règle le nombre de propositions et le chrono par question.
- Page : `public/toile/` (contenus dans `data.js`). Serveur : `src/toile.ts`, route `/toile/ws/<code>`, un salon `ToileSalon` par code ; les salons inactifs s'effacent au bout de 24 heures.
