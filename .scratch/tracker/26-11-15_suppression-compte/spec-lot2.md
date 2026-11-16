# Spec — Suppression de compte, lot 2 : parcours UI

Status: ready
Prérequis : lot 1 livré et commité (`9c705b29`). Contrat serveur :
`docs/svelte-app.md` § « Parcours compte (suppression) — lot 2 » et
`docs/adr/0014-suppression-de-compte.md`.
Périmètre : **client uniquement**. Aucune modification serveur.

## Décisions actées

| Sujet | Décision |
| --- | --- |
| Emplacement | carte « Zone de danger » en bas de `/dashboard/user`, ouvrant une modale en 3 étapes |
| Confirmation | mot de passe + saisie du mot `supprimer` (pas de repli OTP : l'app n'a pas d'inscription sans mot de passe) |
| Successeur | désigné dans le parcours, écriture immédiate via un `update` normal de `teams` (les règles autorisent un membre) |
| Sortie | `globalState.logout()` puis navigation vers `/` avec toast de confirmation |
| Bloqueur tardif | un `400` au delete → relancer l'audit et revenir à l'étape « points à régler » |

## Contrat serveur consommé (déjà livré, ne pas modifier)

- `GET /api/enka/account-deletion-audit` (auth requise) →
  `{ blockers: [{kind, id, label}], warnings: [{kind, id, label}] }`,
  `kind` ∈ `active_loan`, `team_without_successor` (bloqueurs) ;
  `owned_materiel`, `team_deleted` (avertissements). Présent dans les deux
  branches (refus comme proceed).
- `DELETE /api/collections/users/records/{id}` → `204` (compte supprimé),
  `400` (refus métier : `message` nomme prêts et équipes), `404` (déjà parti).
- `PATCH /api/collections/teams/records/{id}` `{ owners: [...] }` — la
  désignation d'un successeur est une écriture normale ; `teams-owners-guard`
  valide côté serveur.

## Étapes

### 1. Service `svelte-app/src/lib/services/pb-account-deletion.ts`

Sur le modèle de `pb-users.ts` (`pb.send`). Exporter :

```ts
export type AuditKind =
  | "active_loan"
  | "team_without_successor"
  | "owned_materiel"
  | "team_deleted";
export interface AuditEntry { kind: AuditKind; id: string; label: string }
export interface DeletionAudit { blockers: AuditEntry[]; warnings: AuditEntry[] }

export async function fetchDeletionAudit(): Promise<DeletionAudit>;
export async function verifyPassword(password: string): Promise<boolean>;
// authWithPassword(globalState.userEmail, password) catch → false ; aucun
// store d'identité n'est muté par cette vérification.
export async function designateSuccessor(
  teamId: string,
  successorId: string,
): Promise<void>;
// Rejoue l'audit avant l'écriture : owners = [successorId] si le compte est
// dernier owner (le seul cas bloquant), et ne touche à rien d'autre.
export async function deleteAccount(): Promise<void>;
// pb.collection("users").delete(globalState.userId) — sans try/catch : la
// modale distingue 400 (refus métier) / 404 (déjà parti) / autres.
```

*Fini quand* : les trois fonctions passent le check et aucune autre couche
n'appelle `pb.send` vers `/api/enka/account-deletion-audit`.

### 2. Modale `svelte-app/src/lib/components/account/AccountDeletionModal.svelte`

Composition `ModalContainer` / `ModalHeader` / `ModalContent` / `ModalFooter`
(même patron que `ConfirmModal.svelte`), titre « Supprimer mon compte ».
State machine `$state` : `"consequences" | "resolve" | "confirm"`, plus
`audit: DeletionAudit | null`, `auditLoading`, `password`, `confirmWord`,
`busy`, `error`.

**Étape 1 — Conséquences.** Texte fixe en deux blocs : ce qui disparaît (compte,
email, avatar, préférences, session) ; ce qui reste (recettes, avis, événements,
dépenses, avec le nom conservé sans lien de compte). Bouton « Continuer » seul.

**Étape 2 — Points à régler.** Au passage, `fetchDeletionAudit()` (loading
`loading-sm`). Trois zones :
- **Bloqueurs** — `active_loan` : message « Clôturez ce prêt avant de
  supprimer votre compte » (liste des `label`, aucun geste dans la modale) ;
  `team_without_successor` : pour chaque équipe, un select des membres
  (membres minus l'utilisateur — la liste des membres n'est pas dans l'audit :
  la lire via `pb.collection("teams").getOne(teamId)` avec
  `expand: "members"` ou depuis `teamsStore` si déjà en cache) + bouton
  « Désigner » par équipe → `designateSuccessor` → refetch de l'audit.
- **Avertissements** — `owned_materiel` : « Vous êtes le propriétaire référent
  de ce matériel ; il restera sans propriétaire » ; `team_deleted` : « Cette
  équipe et tout son contenu (matériel, documents) sera supprimée avec votre
  compte ».
- Si aucun bloqueur : le bouton « Continuer » s'active. « Réactualiser »
  relance l'audit. Erreur réseau : message inline + bouton réessayer.

**Étape 3 — Confirmation.** Deux champs : mot de passe (type password) et mot
de confirmation (saisie exacte de `supprimer`, comparaison insensible à la
casse). Bouton « Supprimer définitivement » (`btn-error`), désactivé tant que
les deux ne sont pas valides et `!busy`. Au clic :
1. `verifyPassword` — échec → erreur inline « Mot de passe incorrect », on
   reste sur l'étape 3.
2. `deleteAccount()` — `204` → `globalState.logout()` puis `navigate("/")` et
   toast `toastService.success("Votre compte a été supprimé")`. `400` →
   relancer l'audit et revenir à l'étape 2 (le message serveur apparaît dans
   la zone bloqueurs). `404` → traiter comme un succès (le compte est déjà
   parti) : même sortie. Autre erreur → message inline, reste sur l'étape 3.

Fermeture de la modale (X, Échap) : n'importe quel instant, aucune
écriture en attente (les désignations de successeur sont déjà commitées, c'est
voulu — Q20). `ModalContainer` n'implémente pas `closeOnBackdropClick` : un
clic hors de la boîte ne ferme pas.

*Fini quand* : la modale rend les trois étapes, respecte les désactivations, et
aucune règle métier n'est dupliquée côté client (le refus reste autoritaire au
serveur).

### 3. Carte « Zone de danger » dans `routes/UserPage.svelte`

Section `section.card.bg-base-100.shadow-xl` en bas, après la carte
notifications. Titre « Zone de danger » sobre (icône `TriangleAlert` de
`@lucide/svelte`), un paragraphe court (« Cette action est définitive. Vos
recettes, avis et participations sont conservés ; votre compte, votre email et
votre avatar sont supprimés. ») et un bouton `btn-outline btn-error` « Supprimer
mon compte » qui ouvre la modale. État `showDeletionModal = $state(false)`.
Aucune logique métier dans la page.

*Fini quand* : la carte n'apparaît que sur `/dashboard/user` et le bouton
ouvre la modale.

### 4. Tests composants (`__tests__/AccountDeletionModal.test.ts`)

Requis par l'ADR 0004 : le composant porte un contrat de données (écriture UI,
état dérivé à conséquence). Patron : `EventTodoModal.test.ts` (props pilotables,
stubs). Couvrir au minimum :
1. étape 1 rend le texte de conséquences ; « Continuer » déclenche le fetch
   d'audit ;
2. bloqueur `active_loan` → bouton « Continuer » désactivé, message listant le
   prêt ;
3. bloqueur `team_without_successor` → select des membres rendu ;
   `designateSuccessor` appelé au clic « Désigner », puis refetch d'audit ;
4. sans bloqueur → « Continuer » mène à l'étape 3 ; mot de passe ou mot
   manquant → bouton désactivé ;
5. `deleteAccount` → `204` : `logout` appelé puis navigation ;
6. `deleteAccount` → `400` : retour à l'étape 2 avec audit refetché ;
7. `verifyPassword` faux → message inline, pas d'appel à `deleteAccount`.

*Fini quand* : les 7 cas passent et le stub journalise les écritures émises
(pattern « preuve zéro écriture » de `docs/svelte-app.md`).

### 5. Documentation

- `docs/svelte-app.md` : compléter la section « Parcours compte » avec ce qui
  est livré (service, modale, carte) — remplacer les tournures prospectives.
- `.scratch/tracker/26-11-15_suppression-compte/spec.md` : ne pas toucher
  (lot 1) ; ce fichier (spec-lot2) reste la trace du lot 2.
- L'entrée de backlog `26-11-14_debt_suppression-compte.md` est supprimée au
  commit si tout est vert (le chantier est clos).

*Fini quand* : la doc décrit l'état livré, sans promesse.

## Hors périmètre

- Tout le serveur (lot 1, déjà livré).
- Le remplacement des modales existantes par un nouveau pattern.
- Un écran dédié « compte supprimé » (Q21 : toast + accueil).
- Les flux multi-onglets post-suppression (comportement existant : la session
  de l'onglet écarté est déjà suspendue par `flux-session`).

## Conventions de travail

- Shell dans `svelte-app/` : workdir de l'outil, jamais un `cd` dans la
  commande.
- Lire avant de coder : `docs/svelte-app.md` (stack, pattern store, canons),
  `docs/ui-conventions.md` (formulaires, boutons, geste retour),
  `.agents/skills/Daisyui_form-patterns/SKILL.md` (fieldset/select),
  `.agents/skills/svelte5-best-practices/SKILL.md` (runes, snippets, props).
- `@lucide/svelte` (jamais `lucide-svelte`), `$props()`/`$derived()` (jamais
  `export let`), composants modale existants, pas de nouvelle dépendance.
- Avant commit : `bun fmt <fichiers>`, `bun run check:app` (racine), `bun run
  test` depuis `svelte-app/`, logs dans `/tmp/agents/`.
- Pas de commit : laisser le worktree au relecteur.
