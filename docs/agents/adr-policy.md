# Politique ADR

Scope: quand écrire un ADR plutôt qu'un doc de domaine, et comment le faire
évoluer. Lire avant d'écrire un ADR, d'amender un existant ou de promouvoir une
décision close.
Maintenance: mettre à jour quand le test d'entrée ou le cycle de vie change.

Un ADR consigne un **arbitrage** ; un doc de domaine dit l'**état courant**.
Confondre les deux produit des ADR nés avant le code, amendés trois fois, puis
lus comme une documentation d'implémentation qu'ils ne sont pas.

## Le test d'entrée — trois conditions cumulatives

1. La décision coûte cher à défaire : refonte multi-modules, migration de
   données, changement de protocole, de modèle ou de framework.
2. Elle contraint l'avenir — c'est un choix, pas un état présent.
3. Une alternative sérieuse a été écartée, et sa trace évitera à un successeur
   de la rejouer.

Une condition manque → convention dans `docs/<domaine>.md`, ou rien.

Formulation de contrôle : « l'état actuel de X est… » est une convention ;
« nous avons choisi A plutôt que B, et changer coûterait R » est un ADR.

## Le moment — après la première exécution

L'ADR s'écrit quand le code l'a éprouvé : une feature livrée dessus, ou une
passe click-through. Avant, la règle vit dans le doc de domaine en sachant
qu'elle changera. Un pari non exercé n'a pas à contraindre son successeur.

## Ce qu'il porte

La décision, les alternatives écartées, un pointeur vers la règle opérante, et —
pour tout ADR accepté à partir du 17-11-2026 — une section
`## Conditions de réouverture`. Ces conditions ne se reconstituent pas après
coup : un ADR antérieur qui n'en porte pas reste tel quel, et la question se
tranche à la première tentative de réouverture.

Le fonctionnement au présent appartient au doc de domaine : **une seule copie de
la règle**, dans le doc ; l'ADR dit pourquoi elle est là. ADR 0016 est le
spécimen — il délègue la règle à `docs/ui-conventions.md` et ne la répète pas.

## Citer un ADR

Dans le code comme dans les docs, un renvoi porte un **identifiant**, avec
éventuellement un motif : `ADR 0008 — périmètre de purge`. Le motif dit de quoi
il s'agit sans ouvrir le fichier ; l'identifiant suffit à le retrouver.

Un renvoi ne porte jamais de numéro de section. Les sections se déplacent, se
renumérotent et se font remplacer ; l'identifiant, lui, ne bouge pas. Quand la
section citée a été remplacée, le renvoi vise l'ADR courant avec le motif courant
— par exemple `ADR 0011 — superviseur unique` pour l'ancien cycle de vie realtime.

La même règle vaut dans le code : le commentaire donne le motif, l'ADR porte
l'arbitrage, le doc porte la règle opérante. Un commentaire qui recopie la règle
la rend caduque dès que le doc change.

## Cycle de vie

- **Amendement daté** — le monde a changé, la décision tient. On ajoute une
  section datée, le corps d'origine reste comme histoire.
- **Supersession** — nouvel ADR qui cite ce qu'il remplace ; l'ancien passe en
  `Remplacé par 00XX`. Un amendement qui remplacerait une section existante est
  une supersession, pas un amendement.
- **Seuil de deux** — deux amendements sur la même décision : ce n'était pas une
  décision. Un ADR de remplacement l'absorbe, ou la décision redescend en
  convention du doc de domaine et l'ADR est clos.
- **Démotion** — quand la décision devient un état du code, la règle part au doc
  de domaine ; l'ADR garde l'histoire de l'arbitrage.

## Corpus antérieur

Les ADR 0001 à 0016 précèdent cette politique. Leur **forme** a été mise en
conformité le 17-11-2026 ; aucun raisonnement daté n'a été réécrit.

- Statut en blockquote daté sur les 16, à la date du premier commit du fichier.
- Pointeur vers la règle opérante ajouté là où il manquait (11 ADR).
- Règle recopiée remplacée par le pointeur : 0004 (doctrine de test), 0009
  (mise en œuvre), 0007 (amendement identique à celui de 0011).
- Supersession rendue visible : 0007 marque ses §1, §2, §3 et §8
  « Remplacé par l'ADR 0011 ».
- Amendement renommé : 0012, « Post-scriptum » → « Amendement 07-11 ».
- Renvois numérotés retirés le 17-11 : 150 commentaires de code et une douzaine
  de docs citaient `ADR xxxx §n`. Ils portent désormais l'identifiant et un motif,
  ou l'ADR courant quand la section visée avait été remplacée.
- Renvois à 0004 retirés des commentaires de tests : la règle est citée par son
  doc porteur, `docs/svelte-app-testing.md`.

Trois pièces restent en l'état, et c'est délibéré :

- **Conditions de réouverture** : absentes de 0001 à 0012, portées en fin de
  Conséquences par 0013 et 0014, en section par 0015 et 0016. Le contexte de
  discussion de 0001-0012 n'existe plus ; les reconstituer produirait une trace
  fausse. L'exigence de « Ce qu'il porte » est donc prospective.
- **0004 échoue le test d'entrée** (une politique de test se défait sans coût) :
  il est démoté, sa règle vit dans `docs/svelte-app-testing.md`, il garde
  l'arbitrage et les alternatives écartées. Les commentaires de tests ne le
  citent plus, ce qui lève l'obstacle à une suppression future — non décidée à
  ce jour.
- **0011 est née avant son exécution** (séquencement du 04-11) et son amendement
  du 06-11 l'a livrée : le corps d'origine reste comme histoire.

## Avant d'écrire

- [ ] les trois conditions du test d'entrée tiennent ;
- [ ] le code a exercé la décision au moins une fois ;
- [ ] la règle opérante a un doc porteur, désigné par un pointeur ;
- [ ] aucune autre copie de la règle n'existe (ADR, doc, commentaire de code) ;
- [ ] tout renvoi à un ADR porte un identifiant et un motif, sans numéro de
      section ; un renvoi vers une section remplacée vise l'ADR courant ;
- [ ] s'il est accepté après le 17-11-2026, il porte une section
      `## Conditions de réouverture`.

Dette, décision en attente et question ouverte vont au tracker : une question
posée dans un doc durable sera tranchée ailleurs et y restera posée.
