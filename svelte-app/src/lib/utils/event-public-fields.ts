/**
 * Champs publics d'un événement : bornes et validation partagées entre la page
 * d'édition et la modale de copie. Le hook serveur
 * `events-public-fields.pb.js` reste autoritaire.
 */

export const EVENT_PUBLIC_DESCRIPTION_MAX = 2000;
export const EVENT_PUBLIC_LOCATION_MAX = 200;

export interface EventPublicFieldsValues {
  description: string;
  location: string;
  dateStart: string;
  dateEnd: string;
}

export interface EventPublicFieldsValidationOptions {
  /** Exige la date de début publique et l'ordre des dates (opt-in public). */
  requireStartDate?: boolean;
}

/** Message d'erreur du premier champ invalide, ou `null` si tout est valide. */
export function validateEventPublicFields(
  fields: EventPublicFieldsValues,
  options: EventPublicFieldsValidationOptions = {},
): string | null {
  if (fields.description.length > EVENT_PUBLIC_DESCRIPTION_MAX) {
    return `La description publique ne doit pas dépasser ${EVENT_PUBLIC_DESCRIPTION_MAX} caractères.`;
  }
  if (fields.location.length > EVENT_PUBLIC_LOCATION_MAX) {
    return `Le lieu public ne doit pas dépasser ${EVENT_PUBLIC_LOCATION_MAX} caractères.`;
  }
  if (options.requireStartDate ?? true) {
    if (!fields.dateStart.trim()) {
      return "Renseignez une date de début publique pour afficher l'événement publiquement.";
    }
    if (fields.dateEnd && fields.dateEnd < fields.dateStart) {
      return "La date de fin publique doit être postérieure ou égale à la date de début publique.";
    }
  }
  return null;
}
