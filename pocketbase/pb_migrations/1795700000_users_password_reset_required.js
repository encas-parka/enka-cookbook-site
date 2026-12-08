/// <reference path="../pb_data/types.d.ts" />

// users.passwordResetRequired — marqueur de compte migré depuis Appwrite.
//
// L'import Appwrite → PB crée chaque compte avec un mot de passe aléatoire
// (les hashes argon2 ne sont pas portables vers bcrypt). Ce booléen, posé à
// vrai par l'import, signifie « l'utilisateur ne connaît pas de mot de passe
// valide » : la page compte lui propose d'en définir un, et l'opérateur peut
// compter les comptes qui n'ont pas encore choisi.
//
// Non masqué : le client doit pouvoir le lire dans son propre record après
// authentification. Défaut faux ; un compte créé après le cutover le porte à
// faux, un hook de confirmation de reset et le script dev le repassent à faux
// (cf. `docs/auth-cutover.md` et `docs/pocketbase_collections.md`).
//
// Down : retrait du champ.

migrate(
  (app) => {
    const users = app.findCollectionByNameOrId("users");

    if (!users.fields.getByName("passwordResetRequired")) {
      users.fields.add(
        new BoolField({
          id: "bool1795700000",
          name: "passwordResetRequired",
          required: false,
          system: false,
          hidden: false,
          presentable: false,
        }),
      );
    }
    app.save(users);
  },
  (app) => {
    const users = app.findCollectionByNameOrId("users");
    users.fields.removeByName("passwordResetRequired");
    app.save(users);
  },
);
