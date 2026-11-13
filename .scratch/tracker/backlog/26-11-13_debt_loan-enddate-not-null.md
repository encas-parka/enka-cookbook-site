> Backlog — ouvert tant que ce fichier existe. Supprimer quand implémenté ou rejeté (l'historique git est l'archive).

Tag: debt · Lane: chantier · Urgence: light · Source: décision produit lot emprunts 13-11 · Ancre: pocketbase/pb_migrations/, svelte-app/src/lib/utils/loan-lifecycle.ts

- **Constat** : `materiel_loan.endDate` est nullable en PocketBase. Le formulaire exige une date de fin à la création/édition, mais l'import Appwrite, une édition admin ou une donnée héritée peuvent produire un prêt `accepted` sans `endDate`. Le domaine le traite alors comme une occupation ouverte (`unbounded`) : la disponibilité est bloquée jusqu'au retour ou à une réparation manuelle.
- **Impact** : un prêt sans fin gèle le matériel sur toutes les périodes futures et reste « En cours » indéfiniment, sans signal d'anomalie dans l'UI. La sécurité de disponibilité est acceptée en attendant.
- **Reco** : migration PocketBase rendant `endDate` requis (non-null) sur `materiel_loan`, avec contrôle/backfill des enregistrements existants ; vérifier l'import Appwrite et le seed. Une fois la contrainte posée, le fallback `unbounded` de `getLoanBlockingWindow` reste une défense en profondeur.
