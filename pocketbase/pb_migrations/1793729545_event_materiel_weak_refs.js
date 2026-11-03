/// <reference path="../pb_data/types.d.ts" />

// `event_materiel.sourceMaterielId` et `loanId` : relations → références
// faibles (texte). Décision : docs/adr/0010-weak-references-and-relations.md.
// Ces deux ids portent une provenance historique (d'où vient une ligne de
// projection) ; aucun usage serveur ne les traverse (règle, hook, expand,
// filtre). En relation, ils bloquaient la suppression du matériel et du prêt
// d'origine.
//
// PocketBase identifie un champ par son id, pas par son nom : un changement de
// type impose de retirer puis recréer le champ avec un id neuf
// (docs/pocketbase_collections.md § Règle de maintenance). Les colonnes
// recréées étant vides, les valeurs sont sauvegardées puis restaurées en SQL
// brut : une sauvegarde record par record réécrirait l'autodate `updated` et
// ferait sauter les curseurs de delta sync des clients.
//
// Down : inverse exact (les ids d'origine des champs relation sont libres à ce
// moment). Limite assumée : si des ids orphelins ont été écrits entre-temps, le
// retour en relation les restaure tels quels — PocketBase ne les valide qu'à la
// prochaine sauvegarde du record concerné.

migrate((app) => {
  const collection = app.findCollectionByNameOrId("event_materiel");

  // 1. Sauvegarde des valeurs (table réelle : annulée avec la transaction de la
  //    migration si la suite échoue).
  app.db().newQuery("DROP TABLE IF EXISTS _t14_weak_refs").execute();
  app.db()
    .newQuery(
      "CREATE TABLE _t14_weak_refs AS SELECT id, sourceMaterielId, loanId FROM event_materiel",
    )
    .execute();

  // 2. Remplacement des champs — mêmes noms, ids neufs.
  collection.fields.removeByName("sourceMaterielId");
  collection.fields.removeByName("loanId");
  collection.fields.add(
    new TextField({
      autogeneratePattern: "",
      help: "",
      hidden: false,
      id: "text2104196813",
      max: 0,
      min: 0,
      name: "sourceMaterielId",
      pattern: "",
      presentable: false,
      primaryKey: false,
      required: false,
      system: false,
      type: "text",
    }),
  );
  collection.fields.add(
    new TextField({
      autogeneratePattern: "",
      help: "",
      hidden: false,
      id: "text1946075832",
      max: 0,
      min: 0,
      name: "loanId",
      pattern: "",
      presentable: false,
      primaryKey: false,
      required: false,
      system: false,
      type: "text",
    }),
  );
  app.save(collection);

  // 3. Restauration des valeurs (`` si la valeur d'origine était vide).
  app.db()
    .newQuery(
      "UPDATE event_materiel SET " +
        "sourceMaterielId = COALESCE((SELECT s.sourceMaterielId FROM _t14_weak_refs s WHERE s.id = event_materiel.id), ''), " +
        "loanId = COALESCE((SELECT s.loanId FROM _t14_weak_refs s WHERE s.id = event_materiel.id), '') " +
        "WHERE id IN (SELECT id FROM _t14_weak_refs)",
    )
    .execute();
  app.db().newQuery("DROP TABLE _t14_weak_refs").execute();
}, (app) => {
  const collection = app.findCollectionByNameOrId("event_materiel");
  const materielCollectionId = app.findCollectionByNameOrId("materiel").id;
  const loanCollectionId = app.findCollectionByNameOrId("materiel_loan").id;

  app.db().newQuery("DROP TABLE IF EXISTS _t14_weak_refs").execute();
  app.db()
    .newQuery(
      "CREATE TABLE _t14_weak_refs AS SELECT id, sourceMaterielId, loanId FROM event_materiel",
    )
    .execute();

  collection.fields.removeByName("sourceMaterielId");
  collection.fields.removeByName("loanId");
  collection.fields.add(
    new RelationField({
      cascadeDelete: false,
      collectionId: materielCollectionId,
      help: "",
      hidden: false,
      id: "relation3822674676",
      maxSelect: 1,
      minSelect: 0,
      name: "sourceMaterielId",
      presentable: false,
      required: false,
      system: false,
      type: "relation",
    }),
  );
  collection.fields.add(
    new RelationField({
      cascadeDelete: false,
      collectionId: loanCollectionId,
      help: "",
      hidden: false,
      id: "relation2132912479",
      maxSelect: 1,
      minSelect: 0,
      name: "loanId",
      presentable: false,
      required: false,
      system: false,
      type: "relation",
    }),
  );
  app.save(collection);

  app.db()
    .newQuery(
      "UPDATE event_materiel SET " +
        "sourceMaterielId = COALESCE((SELECT s.sourceMaterielId FROM _t14_weak_refs s WHERE s.id = event_materiel.id), ''), " +
        "loanId = COALESCE((SELECT s.loanId FROM _t14_weak_refs s WHERE s.id = event_materiel.id), '') " +
        "WHERE id IN (SELECT id FROM _t14_weak_refs)",
    )
    .execute();
  app.db().newQuery("DROP TABLE _t14_weak_refs").execute();
});
