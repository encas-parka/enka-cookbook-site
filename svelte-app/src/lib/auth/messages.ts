/**
 * Textes partagés du parcours de récupération d'accès.
 *
 * Un seul propriétaire pour la confirmation d'envoi : la modale, le bloc de
 * récupération et la page compte affichent exactement le même message. Le
 * texte ne dépend pas de l'existence du compte — il ne révèle donc rien.
 */
export function resetLinkSentMessage(email: string): string {
  const address = email.trim();
  const target = address ? ` à ${address}` : "";
  return `Un lien de réinitialisation vient de vous être envoyé${target}. Pensez à vérifier s'il n'a pas atterri dans votre dossier spam.`;
}
