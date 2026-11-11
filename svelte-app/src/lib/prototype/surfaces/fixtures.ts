/**
 * PROTOTYPE — données figées, aucun store, aucune requête.
 * Deux fiches d'équipe pour juger la répétition du motif (et non un cas isolé).
 */

export interface MockEvent {
  id: string;
  name: string;
  dates: string;
  meals: number;
  participants: number;
  min: number;
  status: string;
  statusClass: string;
  invited?: boolean;
}

export interface MockMateriel {
  name: string;
  qty: number;
  state: string;
  stateClass: string;
}

export interface MockDoc {
  name: string;
  meta: string;
}

export interface TeamBlock {
  id: string;
  name: string;
  location: string;
  description: string;
  members: string[];
  materiels: MockMateriel[];
  events: MockEvent[];
  pastEvents: MockEvent[];
  docs: MockDoc[];
  notes: string;
}

export const teamBlocks: TeamBlock[] = [
  {
    id: "t1",
    name: "Cantine de la Gare",
    location: "Vitry-sur-Seine",
    description:
      "Cuisine collective du mercredi soir : 80 repas pour le marché solidaire, puis repas partagé sur place.",
    members: [
      "Aline",
      "Boris",
      "Chloé",
      "Dan",
      "Émile",
      "Farida",
      "Gaspard",
      "Hugo",
      "Inès",
      "Jules",
      "Karim",
      "Léa",
      "Maël",
      "Nour",
    ],
    materiels: [
      { name: "Marmite 50 L", qty: 2, state: "Complet", stateClass: "" },
      {
        name: "Chariot de transport",
        qty: 1,
        state: "En prêt",
        stateClass: "badge-info",
      },
      {
        name: "Bain-marie",
        qty: 1,
        state: "En réparation",
        stateClass: "badge-error",
      },
    ],
    events: [
      {
        id: "e1",
        name: "Marché solidaire de novembre",
        dates: "08/11",
        meals: 3,
        participants: 9,
        min: 6,
        status: "Confirmé",
        statusClass: "badge-success badge-outline",
      },
      {
        id: "e2",
        name: "Repas de quartier",
        dates: "21/11 au 22/11",
        meals: 2,
        participants: 4,
        min: 8,
        status: "À confirmer",
        statusClass: "badge-warning badge-outline",
        invited: true,
      },
    ],
    pastEvents: [
      {
        id: "e0",
        name: "Soupe des voisins",
        dates: "12/10",
        meals: 1,
        participants: 11,
        min: 5,
        status: "Terminé",
        statusClass: "badge-ghost",
      },
    ],
    docs: [
      { name: "Charte de la cantine", meta: "modifié il y a 2 jours" },
      { name: "Inventaire 2026", meta: "modifié la semaine dernière" },
      { name: "Contacts fournisseurs", meta: "modifié il y a 3 semaines" },
    ],
    notes:
      "Deux bacs gastronorm manquants, un couvercle fêlé. Le chariot est revenu nettoyé.",
  },
  {
    id: "t2",
    name: "Atelier Pain",
    location: "Montreuil",
    description:
      "Fournée du samedi matin : 40 pains au levain, deux fours à bois, farine locale.",
    members: ["Ana", "Bilal", "Claire", "Dounia", "Eliott", "Zoé"],
    materiels: [
      { name: "Pétrin 25 kg", qty: 1, state: "Complet", stateClass: "" },
      {
        name: "Bannetons",
        qty: 12,
        state: "En prêt",
        stateClass: "badge-info",
      },
    ],
    events: [
      {
        id: "e3",
        name: "Fournée de novembre",
        dates: "15/11",
        meals: 1,
        participants: 5,
        min: 4,
        status: "Confirmé",
        statusClass: "badge-success badge-outline",
      },
    ],
    pastEvents: [],
    docs: [
      { name: "Recettes de base", meta: "modifié hier" },
      { name: "Suivi du four à bois", meta: "modifié il y a 1 mois" },
    ],
    notes: "Bannetons rendus propres, deux manquants à relancer.",
  },
];

export function memberNames(block: TeamBlock): string {
  return block.members.join(", ");
}
