# Click-through — passes humaines du run 07-15

> Passe de validation à l'écran, à faire en fin de lot (ou au portal de
> chaque ticket). Les critères click-through des tickets restent `[ ]` tant
> que la passe n'est pas faite. Deux navigateurs/profiles réels si
> multi-users — **jamais deux onglets du même profil** (mono-identité :
> localStorage/Dexie partagés, le login de l'un purge le cache de l'autre).
> Serveurs : `bun run dev:pb` (8090) puis, dans `svelte-app/`, `bun run dev`
> (5173). Comptes dev : `dev-ghalb@example.org` + `dev-marionael@example.org`,
> mot de passe `REDACTED-DEV-PASSWORD`.

## Ticket 07 — resync event_materiel scoppé

**Flux** : les rows `event_materiel` de l'event actif se rattrapent au retour
réseau, sans reload.

1. Se connecter (ghald), ouvrir une page event avec des materiels d'event —
   noter le compte affiché.
2. Couper PocketBase (`pkill pocketbase`).
3. Pendant la coupure, faire apparaître un nouvel apport sur cet event,
   au choix :
   - **Variante A (un seul navigateur)** : injecter une row dans
     `pocketbase/pb_data/data.db` (sqlite CLI ou `python3` + module sqlite3) —
     cloner une row existante de la table `event_materiel` de cet event,
     nouvel id, `updated` frais. Base dev jetable.
   - **Variante B (deux navigateurs)** : dans le second navigateur/profile,
     marion ouvre le même event et ajoute un item.
4. Relancer `bun run dev:pb`.
5. Attendre la reconnexion SSE (ou masquer l'onglet ghald > 30 s puis le
   réactiver — `visibilitychange` déclenche le resync).
6. **Attendu sans reload** : la nouvelle row apparaît dans la liste.

## Ticket 08 — registre (à périmètre constant)

Boot authentifié / boot visiteur / login / logout / resync : comportement
identique à l'avant-ticket (le registre coexiste, les listes pilotent encore).
Rien de nouveau à l'écran — passe légère de non-régression si le lot 07-08
est passé d'un coup.

*(les entrées 09-15 s'ajoutent à mesure des portals)*
