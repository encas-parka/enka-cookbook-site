---
name: piste-architecture
description: "Mène une piste d'architecture retenue jusqu'à une décision explicite sans solliciter l'utilisateur : analyse solo, contre-expertise de pertinence puis arbitrage des questions par un second agent, spec et tickets, revue par un troisième agent, verdict et parking. À appeler juste après `improve-codebase-architecture`, dès que l'utilisateur désigne une piste à attaquer ; aussi quand une piste en cours doit être réévaluée, réduite ou parquée."
---

# Piste d'architecture — de la piste retenue au spec tranché

Une piste sortie d'un rapport d'architecture n'est pas un travail : c'est une
hypothèse. Ce skill la mène jusqu'à une décision tenable — faire, réduire,
parquer — en trois voix qui ne se confondent pas, et **sans solliciter
l'utilisateur** au-delà du « traite cette piste ».

Le risque couvert : l'agent qui a produit la piste la défend. Il a mesuré, il a
écrit le rapport, il connaît le sujet — donc il chiffre trop gros, sous-estime
le coût, et ses questions orientent les réponses. La contre-expertise, puis
l'arbitrage par un autre agent, cassent ce biais.

## Rôles

- **Agent 1** — la session courante. Analyse la piste, formule les questions et
  leurs recommandations, arbitre en dernier ressort, écrit le dossier, rend le
  verdict. Ne se délègue jamais.
- **Agent 2** — contre-expertise puis arbitrage. Dispatched une fois, réutilisé
  par `sessionID` pour les rounds d'arbitrage : il garde le contexte de la
  piste et de sa propre contre-expertise.
- **Agent 3** — revue du dossier, dispatché neuf : faisabilité et pertinence,
  sans le contexte de rédaction.

Tous deux en lecture seule (type `analyst`) : ils rendent un avis ou une
décision motivée, ils n'éditent rien.

Vocabulaire de conception : skill `codebase-design` (deep module, shallow,
seam, leverage, locality) — l'employer, pas le paraphraser.

## Le parcours

### 1. Cadre et analyse solo

Relire le rapport (`.scratch/architecture-review/<date>.html`) et les décisions
déjà prises par l'utilisateur. Nommer la piste en une phrase, avec son
périmètre.

Le rapport n'est **pas** un dossier de faits : ses chiffres sont des indices
produits par l'agent qui l'a écrit — donc par toi. Avant toute question,
recompter et vérifier soi-même : surface réelle des modules cités, tests
existants qui exercent ce qu'on toucherait, consommateurs non listés, cycles de
vie (`initialize`, `reset`, `destroy`, effets racines).

**Fini quand :** la piste est nommée, ses chiffres sont recomptés, et la liste
des contraintes découvertes tient en quelques lignes — y compris celles que le
rapport ignorait.

### 2. Contre-expertise (agent 2)

Dispatch d'un `analyst` avec un brief qui demande :

- une note de **valeur nette par lot** (gain réel − coût/risque), et le
  problème que chaque lot supprime **et** ne supprime pas ;
- ce qui, dans le rapport et dans ton analyse, ne tient pas à l'examen
  (chiffres, faisabilité, arguments de testabilité) ;
- les **alternatives moins chères** que la piste complète, avec ce que chacune
  règle et ne règle pas ;
- des **signaux d'arrêt observables** (un chiffre, un test, une expérience à
  blanc) ;
- sa recommandation franche.

Le brief donne la piste, les faits recomptés et les contraintes ; jamais la
conclusion souhaitée.

**Fini quand :** l'avis rend une valeur par lot, au moins une alternative
chiffrée et un critère d'arrêt, avec des ancres `fichier:ligne`.

### 3. Porte de pertinence

- **La piste ne vaut pas son coût** → ne pas aller plus loin. Rapporter l'avis à
  l'utilisateur, donner le tien, proposer le parking (étape 7). Parquer n'est
  pas une décision technique : elle attend son accord.
- **La piste tient** → continuer, sur le périmètre que la contre-expertise a
  réduit.

**Fini quand :** le périmètre à arbitrer est écrit — ce qui reste dans la piste,
ce qui en sort.

### 4. Arbitrage par agent 2

C'est le grilling, sauf que l'interlocuteur est l'agent 2, pas l'utilisateur.

Formuler les questions par fronts : un round = toutes les questions dont les
prérequis sont déjà tranchés, chacune avec **ta recommandation motivée**. Les
faits se cherchent, jamais ne se demandent : `grep`, lecture, dispatch avant
d'écrire la question.

Le brief d'arbitrage demande, pour **chaque** question : une décision, la raison
en une phrase, et l'autorisation explicite de rejeter la recommandation quand
il en voit une meilleure ; plus le droit de déclarer une question mal posée ou
une contrainte oubliée. Un arbitrage qui approuve tout sans motiver est un
cautionnement, pas un arbitrage : le redemander.

Les rounds s'enchaînent sur le même sous-agent (`sessionID`) : ce que le round
précédent a rendu décidable devient le suivant. Une décision de produit et une
décision d'architecture qui dépendent l'une de l'autre ne partagent pas le même
round.

Agent 1 reste l'arbitre final : il peut refuser un avis, à condition de motiver
le refus dans la spec.

**Fini quand :** la frontière est vide — chaque branche visitée, chaque question
tranchée ou explicitement écartée avec sa raison — et les désaccords entre les
deux agents sont consignés.

### 5. Dossier : spec et tickets (agent 1)

Conventions de `docs/agents/issue-tracker.md` : `spec.md` +
`issues/NN-<slug>.md`, un fichier par ticket, `Type:` et `Status:` en tête. Le
dossier vit dans `.scratch/tracker/<YY-MM-DD>_<feature>/`.

La spec reprend **toutes** les décisions du round d'arbitrage — y compris celles
qui changent un comportement observable — avec, pour chacune, la raison retenue
et le désaccord s'il y en a eu un. Chaque ticket : Contexte (quoi lire, quelles
ancres), Travail, Critères d'achèvement **checkables** (commandes, greps,
comptes), Hors périmètre.

**Fini quand :** aucune décision arbitrée n'est absente de la spec, et chaque
ticket se termine sur des critères qu'un tiers peut vérifier sans toi.

### 6. Revue du dossier (agent 3)

Dispatch d'un second `analyst`, avec les décisions arbitrées comme acquises et
**sans** le brief d'arbitrage : il doit pouvoir contester le cadre, pas
seulement l'exécution. Le brief demande de vérifier :

- la **faisabilité contre le code réel** : recompter les chiffres du dossier,
  vérifier chaque ancre, confronter les types et signatures cités ;
- les **consommateurs non listés** et les **tests existants** qui exercent ce
  qu'on retire (`grep -rn <membre>`) ;
- la **cohérence spec ↔ tickets** et le respect du hors-périmètre ;
- les **comportements qui changeraient** sans être actés ;
- les conventions du projet (`AGENTS.md`, politique de test, tracker) ;
- une **contestation explicite de la pertinence** : ce chantier vaut-il encore
  son coût, maintenant que le dossier est précis ?

**Fini quand :** la revue rend un verdict par ticket, des findings classés par
gravité avec preuve `fichier:ligne`, et la liste séparée de ce que le dossier a
**factuellement faux**.

### 7. Verdict à l'utilisateur (agent 1)

Rapporter, dans cet ordre :

- **les décisions prises en son nom** — la liste de ce qui a été arbitré entre
  agents, avec la raison ; c'est le seul endroit où il peut encore objecter ;
- ce que la revue a corrigé, **y compris tes propres chiffres** — dis-le
  franchement, c'est là que se joue la confiance ;
- **ton avis personnel** sur la pertinence, distinct des avis des deux agents.
  Une synthèse n'est pas un verdict : si tu as changé d'avis, dis-le et dis
  pourquoi.

**Fini quand :** l'utilisateur tient une décision unique et sans ambiguïté —
faire, réduire, ou parquer.

### 8. Parking

Quand la réponse est « pas maintenant » :

- une entrée `findings/someday/<YY-MM-DD>_debt_<slug>.md`, auto-portante :
  constat mesuré, décision et son motif, ce qui resterait valable,
  **conditions de réouverture observables** ;
- le dossier de feature est **supprimé** — une spec qui n'aura pas été suivie
  est un piège pour plus tard, et la convention du tracker veut qu'un dossier
  clos disparaisse ;
- le rapport d'architecture reste : il documente les pistes, pas le travail.

**Fini quand :** le finding se lit sans le dossier, et le dossier n'existe plus.

## Ce qu'une session a coûté à apprendre

Référence, à relire avant de chiffrer une piste.

- **Mesurer avant de vendre.** Un « 62 membres » venu d'un `grep -c`
  approximatif a orienté tout le choix de piste ; la vraie mesure était 21.
  Recompter à la main, avec le bon prédicat, avant de dimensionner.
- **Le coût de préservation domine.** Chercher d'abord les tests existants qui
  exercent les membres à retirer, les consommateurs non listés, les cycles de
  vie. Ce coût ne diminue pas quand le gain rétrécit.
- **Un argument de testabilité se vérifie.** Regarder si le test est déjà
  possible sans le refactor. Ici le panneau était déjà testable avec un store
  doublé : l'argument principal du lot le plus cher était faux.
- **Cœur partagé, idiosyncrasie locale.** Ce dont un seul consommateur a besoin
  reste chez lui (ici la liaison URL produits, ses dix clés et ses douze
  tests). Généraliser depuis le consommateur le plus atypique fait plier le
  schéma et fait payer aux autres des besoins qui ne sont pas les leurs.
- **La pertinence a un critère, pas un adjectif.** Un bug nommé, une friction
  nommée, ou un consommateur qui arrive. « Plus propre » ne déclenche rien.
- **Les signaux d'arrêt s'écrivent avant.** Un chiffre à recompter, un mapping
  à blanc, un test à écrire sans migration : posés avant le premier commit, ils
  tranchent après.
- **Le rapport d'architecture est un point de départ, pas une vérité.** Ses
  chiffres, ses bénéfices et ses badges de force sont des hypothèses de l'agent
  qui l'a écrit.
- **Un agent qui approuve tout ne débiaise rien.** Exiger une décision motivée
  par question, et la permission explicite de rejeter ta recommandation.

## Cycle de vie des artefacts

| Artefact | Emplacement | Devient obsolète quand |
| --- | --- | --- |
| Rapport d'architecture | `.scratch/architecture-review/<date>.html` | les pistes sont tranchées depuis plus d'un mois |
| Dossier spec + tickets | `.scratch/tracker/<date>_<feature>/` | clos : supprimé, le durable promu dans `docs/` |
| Finding de parking | `.scratch/tracker/findings/someday/` | une condition de réouverture se réalise |
| Décision non réversible | `docs/adr/` | — |

Un fait durable appris en route (invariant, piège, convention) va dans `docs/`
dans la même session ; le dossier n'en est jamais la seule copie.
