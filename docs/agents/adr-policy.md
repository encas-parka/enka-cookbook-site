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

La décision, les alternatives écartées, les conditions de réouverture, et un
pointeur vers la règle opérante. Le fonctionnement au présent appartient au
doc de domaine : **une seule copie de la règle**, dans le doc ; l'ADR dit
pourquoi elle est là. ADR 0016 est le spécimen — il délègue la règle à
`docs/ui-conventions.md` et ne la répète pas.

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

## Avant d'écrire

- [ ] les trois conditions du test d'entrée tiennent ;
- [ ] le code a exercé la décision au moins une fois ;
- [ ] la règle opérante a un doc porteur, désigné par un pointeur ;
- [ ] aucune autre copie de la règle n'existe (ADR, doc, commentaire de code).

Dette, décision en attente et question ouverte vont au tracker : une question
posée dans un doc durable sera tranchée ailleurs et y restera posée.
