<script lang="ts">
  /**
   * Fiche de retour d'un emprunt : déclaration de l'état de chaque
   * matériel (ok / à réparer / manquant), notes de retour et validation.
   *
   * Cœur sans chrome : la page dossier (onglet Retour) est son enveloppe
   * et déclenche `submit()` / `exportSheet()` depuis la navbar. Le parent
   * fournit l'emprunt, reçoit `onCompleted` et lit `valid` / `saving` /
   * `dirty`.
   *
   * Grammaire de déclaration — l'esprit : la fiche doit inciter à
   * vérifier, pas permettre un « oui oui » expéditif :
   * - rangées groupées par type, tout déplié ; en-tête de groupe avec
   *   badge d'avancement et raccourci « tout est ok » qui passe par une
   *   confirmation (« Vous confirmez avoir vérifié… ») et n'atteste que
   *   les rangées non déclarées ;
   * - en bout de lecture, deux toggles exclusifs et toujours actifs :
   *   « Ok ×N » atteste que tout est revenu intact (re-click décoche ;
   *   avec un problème déclaré, une confirmation propose de le retirer),
   *   « Un problème » ouvre le panneau de déclaration (re-click le
   *   referme tant que rien n'est saisi, reste plein sinon) — « retirer
   *   le problème » est le seul geste direct qui remet à zéro ;
   * - le panneau problème porte les valeurs (manquants / à réparer ;
   *   bascules pour une quantité de 1) : les valeurs font foi, la
   *   rangée est déclarée dès qu'une valeur est saisie — « retirer le
   *   problème » remet à zéro, un lien renvoie aux notes pour détailler ;
   * - validation : chaque matériel est déclaré (attesté, ou problème
   *   déclaré).
   */
  import { untrack } from "svelte";
  import { toastService } from "$lib/services/toast.service.svelte";
  import { reportActionError } from "$lib/utils/report-action-error";
  import { allowWrite } from "$lib/utils/write-guard.svelte";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import type {
    EnrichedMaterielLoan,
    MaterielLoanItem,
  } from "$lib/types/materiel.types";
  import {
    buildLoanReturnMarkdown,
    type LoanReturnItem,
  } from "$lib/utils/loan-return-markdown";
  import { shareOrDownload, toSlug } from "$lib/utils/share-utils";
  import {
    addCalendarDays,
    formatDateDayMonthShort,
    toInputDate,
    todayInputDate,
  } from "$lib/utils/date-helpers";
  import { groupByTypeOrder } from "$lib/utils/materiel-list.utils";
  import {
    getMaterielTypeConfig,
    getLoanPhaseConfig,
  } from "$lib/utils/materiel.utils";
  import {
    getImpactedLoans,
    getLoanEditPolicy,
  } from "$lib/utils/loan-lifecycle";
  import MaterielTypeGroup from "../MaterielTypeGroup.svelte";
  import LoanItemReadRow from "./LoanItemReadRow.svelte";
  import ConfirmModal from "../../ui/ConfirmModal.svelte";
  import {
    AlertTriangle,
    Ban,
    Calendar,
    CalendarClock,
    Check,
    Info,
    Package,
    User,
    Users,
    X,
  } from "@lucide/svelte";

  interface ReturnRow {
    materielId: string;
    materielName: string;
    materielType: string | null;
    quantity: number;
    lostQuantity: number;
    brokenQuantity: number;
    /**
     * Attestation « vérifié » de l'utilisateur — le cas nominal « tout
     * est revenu intact », posée d'un geste sur une rangée sans valeur.
     */
    okChecked: boolean;
    /** Panneau problème ouvert sous la ligne. */
    panelOpen: boolean;
  }

  interface Props {
    /** Emprunt à retourner. */
    loan: EnrichedMaterielLoan;
    /** Appelé après un retour enregistré. */
    onCompleted?: () => void;
    /** Appelé après un « Emprunt non effectué » (prêt clôturé). */
    onNonOccurrence?: () => void;
    /** Le prêt est déjà clôturé : la fiche est en lecture seule. */
    isReadOnly?: boolean;
    /** La déclaration est-elle complète ? */
    valid?: boolean;
    /** Enregistrement en cours (état du bouton de l'enveloppe). */
    saving?: boolean;
    /** L'utilisateur a-t-il modifié la déclaration ? (garde de navigation) */
    dirty?: boolean;
  }

  let {
    loan,
    onCompleted,
    onNonOccurrence,
    isReadOnly = $bindable(false),
    valid = $bindable(false),
    saving = $bindable(false),
    dirty = $bindable(false),
  }: Props = $props();

  let showEarlyReturnModal = $state(false);
  let showNonOccurrenceConfirm = $state(false);
  let returnNotes = $state("");
  let returnedAt = $state<string | null>(null);
  let materielsReturns = $state<ReturnRow[]>([]);
  /** Date de retour tardive annoncée (brouillon du geste d'annonce). */
  let announceDate = $state("");
  let announceSaving = $state(false);
  let nonOccurrenceSaving = $state(false);
  /** Champ date, ciblé par le bouton de header « Annoncer un retour tardif ». */
  let announceEl = $state<HTMLInputElement | null>(null);
  /** Groupe en cours d'attestation via le raccourci « tout est ok ». */
  let confirmGroup = $state<{ type: string; rows: ReturnRow[] } | null>(null);
  /** Ligne dont l'attestation « Ok » doit retirer un problème déclaré. */
  let confirmOkRow = $state<ReturnRow | null>(null);
  /** Champ notes, ciblé par le lien « préciser dans les notes ». */
  let notesEl = $state<HTMLTextAreaElement | null>(null);

  const policy = $derived(getLoanEditPolicy(loan));
  const canNonOccurrence = $derived(policy.canNonOccurrence && !isReadOnly);

  /** Première date annonçable : strictement après la fin, et au moins aujourd'hui. */
  const minAnnounceDate = $derived.by(() => {
    const today = todayInputDate();
    const end = toInputDate(loan.endDate);
    const afterEnd = end ? addCalendarDays(end, 1) : today;
    return afterEnd > today ? afterEnd : today;
  });
  const announceValid = $derived(
    announceDate !== "" && announceDate >= minAnnounceDate,
  );
  const announceDirty = $derived(
    announceDate !== toInputDate(loan.expectedReturnDate),
  );

  /**
   * Réservations impactées par l'extension effective. Le brouillon de date
   * annoncée fait foi : la liste se resserre à mesure que l'emprunteur choisit
   * une date, et reste « toutes les futures » tant que le prêt est unbounded.
   */
  const impactedLoans = $derived(
    getImpactedLoans(
      {
        ...loan,
        expectedReturnDate: announceDate || loan.expectedReturnDate,
      },
      materielStore.loans,
    ),
  );

  // Init : une fois par (emprunt, statut). Rejouer l'init à chaque mise à jour
  // du store effacerait les déclarations en cours de saisie.
  let initializedKey = $state<string | null>(null);

  // --- Garde de navigation : signature de la déclaration courante ---
  let baseline = $state("");

  const isDirty = $derived(baseline !== "" && currentSignature() !== baseline);

  // --- Regroupement et validation ---

  const groupedReturns = $derived(
    groupByTypeOrder(materielsReturns, (r) => r.materielType),
  );

  const undeclaredCount = $derived(
    materielsReturns.filter((item) => !isRowDeclared(item)).length,
  );

  const isValid = $derived(undeclaredCount === 0);

  $effect(() => {
    const key = `${loan.id}:${loan.status}`;
    if (initializedKey === key) return;
    initializedKey = key;

    // La phase fait foi : `returned`, `archived` et `accepted` portant
    // `returnedAt` sont tous des retours enregistrés — fiche en lecture seule.
    isReadOnly = getLoanEditPolicy(loan).phase === "returned";
    returnedAt = loan.returnedAt
      ? new Date(loan.returnedAt).toLocaleDateString("fr-FR")
      : null;
    returnNotes = loan.returnNotes || "";
    announceDate = toInputDate(loan.expectedReturnDate);

    materielsReturns = loan.materielItems.map((item) => {
      const materiel = materielStore.getMaterielById(item.materielId);

      if (isReadOnly) {
        const lost = item.lostQuantity || 0;
        const broken = item.brokenQuantity || 0;
        return {
          materielId: item.materielId,
          materielName: item.materielName,
          materielType: materiel?.type || null,
          quantity: item.quantity,
          lostQuantity: lost,
          brokenQuantity: broken,
          okChecked: true,
          panelOpen: false,
        };
      }

      return {
        materielId: item.materielId,
        materielName: item.materielName,
        materielType: materiel?.type || null,
        quantity: item.quantity,
        lostQuantity: 0,
        brokenQuantity: 0,
        okChecked: false,
        panelOpen: false,
      };
    });

    // La baseline « dirty » se capture une fois le remplissage terminé.
    baseline = untrack(currentSignature);
  });

  $effect(() => {
    dirty = isDirty;
  });

  $effect(() => {
    valid = isValid;
  });

  // --- Déclarations ---

  function currentSignature(): string {
    return JSON.stringify({
      notes: returnNotes,
      items: materielsReturns.map((item) => [
        item.okChecked,
        item.lostQuantity,
        item.brokenQuantity,
      ]),
    });
  }

  /** Valeurs de problème déclarées sur la rangée (manquants + à réparer). */
  function problemOf(item: ReturnRow): number {
    return item.lostQuantity + item.brokenQuantity;
  }

  /**
   * Rangée déclarée : attestée par l'utilisateur (« Ok », cas nominal),
   * ou portant un problème déclaré — les valeurs saisies font foi.
   */
  function isRowDeclared(item: ReturnRow): boolean {
    return item.okChecked || problemOf(item) > 0;
  }

  /** Résumé lisible des valeurs déclarées (« 1 manquant et 2 à réparer »). */
  function problemSummary(item: ReturnRow): string {
    const parts: string[] = [];
    if (item.lostQuantity > 0)
      parts.push(
        `${item.lostQuantity} manquant${item.lostQuantity > 1 ? "s" : ""}`,
      );
    if (item.brokenQuantity > 0) parts.push(`${item.brokenQuantity} à réparer`);
    return parts.join(" et ");
  }

  /**
   * Bascule « Un problème » : ouvre le panneau ; le referme tant que
   * rien n'y est déclaré. Avec des valeurs saisies, le bouton reste
   * plein (affichage de l'état) mais le re-click est inopérant —
   * « retirer le problème » reste le seul geste qui remet à zéro (un
   * toggle destructeur gommerait la déclaration d'un faux clic).
   */
  function toggleProblem(item: ReturnRow) {
    if (problemOf(item) > 0) return;
    if (item.panelOpen) {
      item.panelOpen = false;
    } else {
      item.okChecked = false;
      item.panelOpen = true;
    }
  }

  /**
   * « Retirer le problème » : remet les valeurs à zéro et referme le
   * panneau — le seul geste qui annule une déclaration renseignée.
   */
  function retractProblem(item: ReturnRow) {
    item.lostQuantity = 0;
    item.brokenQuantity = 0;
    item.panelOpen = false;
  }

  /**
   * Bascule « Ok » : atteste le cas nominal — refermant au passage un
   * panneau resté ouvert à zéro —, re-click décoche (annuler un faux
   * clic). Sur une ligne avec problème déclaré, passe par une
   * confirmation : attester effacera la déclaration.
   */
  function toggleOk(item: ReturnRow) {
    if (problemOf(item) > 0) {
      confirmOkRow = item;
      return;
    }
    item.okChecked = !item.okChecked;
    if (item.okChecked) item.panelOpen = false;
  }

  /** Sortie de la confirmation « Ok » : retire le problème puis atteste. */
  function confirmOk() {
    if (!confirmOkRow) return;
    retractProblem(confirmOkRow);
    confirmOkRow.okChecked = true;
    confirmOkRow = null;
  }

  /**
   * Une unité (quantité 1) : les boutons-valeur du panneau sont des
   * toggles — recliquer la valeur active la démarque.
   */
  function setTri(item: ReturnRow, kind: "lost" | "broken") {
    const active =
      kind === "lost" ? item.lostQuantity > 0 : item.brokenQuantity > 0;
    if (active) {
      if (kind === "lost") item.lostQuantity = 0;
      else item.brokenQuantity = 0;
      return;
    }
    if (kind === "lost") item.lostQuantity = 1;
    else item.brokenQuantity = 1;
    item.okChecked = false;
  }

  /**
   * Saisie quantité > 1 : borne la valeur pour que manquant + à réparer ne
   * dépasse pas la quantité empruntée, et décoche l'attestation — elle
   * porte sur les valeurs courantes, toute édition l'invalide.
   */
  function onQty(item: ReturnRow, which: "lost" | "broken", value: number) {
    const parsed = Number.isNaN(value) ? 0 : Math.max(0, value);
    const other = which === "lost" ? item.brokenQuantity : item.lostQuantity;
    const capped = Math.min(parsed, item.quantity - other);
    if (which === "lost") item.lostQuantity = capped;
    else item.brokenQuantity = capped;
    item.okChecked = false;
  }

  /**
   * Raccourci de groupe : n'atteste que les rangées non déclarées — une
   * rangée avec problème déclaré est épargnée — et referme leur panneau.
   */
  function markRowsOk(rows: ReturnRow[]) {
    for (const row of rows) {
      if (!isRowDeclared(row)) {
        row.okChecked = true;
        row.panelOpen = false;
      }
    }
  }

  /** Fait défiler jusqu'aux notes et y place le curseur. */
  function focusNotes() {
    notesEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    notesEl?.focus();
  }

  // --- Retour annoncé ---

  /**
   * Annonce (ou ajuste) la date de retour tardive. Geste distinct de la
   * prolongation : il ne déplace pas `endDate`, il déclare une prévision qui
   * bloque la disponibilité jusqu'à cette date.
   */
  async function saveAnnouncement() {
    if (!allowWrite() || !announceValid || announceSaving) return;
    announceSaving = true;
    try {
      await materielStore.updateLoan(loan.id, {
        expectedReturnDate: announceDate,
      });
      toastService.success("Date de retour annoncée");
    } catch (error) {
      reportActionError(error, { context: "LoanReturnForm.announce" });
    } finally {
      announceSaving = false;
    }
  }

  // --- Emprunt non effectué ---

  /**
   * Clôture un prêt où rien n'a été retiré : même chemin que l'annulation
   * (`canceled` + retrait des projections event), sans déclarer un faux retour.
   */
  async function confirmNonOccurrence() {
    if (!allowWrite()) return;
    showNonOccurrenceConfirm = false;
    nonOccurrenceSaving = true;
    try {
      await materielStore.cancelLoan(loan.id);
      toastService.success("Emprunt non effectué : matériel libéré");
      onNonOccurrence?.();
    } catch (error) {
      reportActionError(error, { context: "LoanReturnForm.nonOccurrence" });
    } finally {
      nonOccurrenceSaving = false;
    }
  }

  // --- Validation du retour ---

  function handleSubmit() {
    if (!allowWrite()) return;
    if (!isValid || saving) return;

    // Vérifier si le retour est effectué avant la endDate
    const now = new Date();
    const endDate = new Date(loan.endDate || "");

    if (now < endDate) {
      // Retour anticipé : ouvrir le modal de confirmation
      showEarlyReturnModal = true;
    } else {
      // Retour normal : procéder directement
      confirmSubmit();
    }
  }
  // Confirmer et envoyer le retour
  async function confirmSubmit() {
    if (!allowWrite()) return;
    showEarlyReturnModal = false;
    saving = true;

    try {
      // Préparer les items avec les quantités mises à jour
      const materiels: MaterielLoanItem[] = materielsReturns.map((item) => ({
        materielId: item.materielId,
        materielName: item.materielName,
        quantity: item.quantity,
        lostQuantity: item.lostQuantity,
        brokenQuantity: item.brokenQuantity,
      }));

      await materielStore.completeLoanWithReturn(loan.id, {
        materiels,
        returnNotes: returnNotes.trim() || undefined,
      });

      toastService.success("Retour enregistré avec succès");
      onCompleted?.();
    } catch (error) {
      reportActionError(error, { context: "LoanReturnForm.complete" });
    } finally {
      saving = false;
    }
  }

  // --- Export Markdown de la fiche ---

  function handleExport() {
    const markdown = buildLoanReturnMarkdown({
      responsibleName: loan.responsibleName,
      startDate: loan.startDate,
      endDate: loan.endDate,
      eventName: loan.eventName,
      notes: returnNotes,
      returnedAt: isReadOnly ? loan.returnedAt : null,
      items: materielsReturns.map((item): LoanReturnItem => ({
        materielName: item.materielName,
        quantity: item.quantity,
        lostQuantity: item.lostQuantity,
        brokenQuantity: item.brokenQuantity,
      })),
    });

    const slug =
      toSlug(loan.eventName || loan.responsibleName || "") || "reservation";
    shareOrDownload(markdown, `${slug}-retour.md`, "Fiche de retour exportée");
  }

  // --- API impérative (l'enveloppe porte les boutons : navbar de la page) ---

  /** Déclenche la validation, avec son éventuelle confirmation de retour anticipé. */
  export function submit() {
    handleSubmit();
  }

  /** Exporte la fiche de retour (état déclaré courant) en Markdown. */
  export function exportSheet() {
    handleExport();
  }

  /** Cible le champ de date annoncée depuis le bouton de header du dossier. */
  export function focusAnnounce() {
    announceEl?.scrollIntoView({ behavior: "smooth", block: "center" });
    announceEl?.focus();
  }
</script>

<div class="space-y-4">
  <!-- N1 contexte : guide, équipe, emprunteur, période -->
  <div class="card bg-base-100 max-sm:card-xs shadow-sm">
    <div class="card-body gap-3">
      {#if !isReadOnly}
        <!-- Guide de déclaration : la grammaire en une ligne, avant la liste -->
        <div class="alert alert-soft alert-info">
          <Info size={20} />
          <span>
            Vérifiez chaque matériel : « Ok » s'il est revenu intact, « Un
            problème » pour déclarer du matériel manquant ou à réparer.
          </span>
        </div>
      {/if}

      {#if isReadOnly && returnedAt}
        <div class="alert alert-info max-md:alert-vertical">
          <Package size={20} />
          <div>
            <div class="font-bold">Retourné</div>
            <div class="text-sm">Le {returnedAt}</div>
          </div>
        </div>
      {/if}

      <div class="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        {#if loan.ownerName}
          <span class="flex items-center gap-2">
            <Users class="size-4 opacity-60" />
            {loan.ownerName}
          </span>
        {/if}
        {#if loan.responsibleName}
          <span class="flex items-center gap-2">
            <User class="size-4 opacity-60" />
            {loan.responsibleName}
          </span>
        {/if}
        {#if loan.startDate && loan.endDate}
          <span class="flex items-center gap-2">
            <Calendar class="size-4 opacity-60" />
            du {formatDateDayMonthShort(loan.startDate)} au
            {formatDateDayMonthShort(loan.endDate)}
          </span>
        {/if}
      </div>

      {#if canNonOccurrence}
        <div
          class="border-base-200 flex flex-wrap items-center justify-between gap-2 border-t pt-3"
        >
          <p class="text-sm opacity-70">Le matériel n'a pas été retiré ?</p>
          <button
            class="btn btn-outline btn-error btn-sm"
            onclick={() => (showNonOccurrenceConfirm = true)}
            disabled={saving || nonOccurrenceSaving}
          >
            <Ban size={16} />
            Emprunt non effectué
          </button>
        </div>
      {/if}
    </div>
  </div>

  {#if policy.canViewAnnouncedReturn}
    <div class="card bg-base-100 max-sm:card-xs shadow-sm">
      <div class="card-body">
        <h2 class="card-title mb-4">
          <CalendarClock size={20} />
          Retour annoncé
        </h2>
        {#if isReadOnly}
          <p class="text-sm">
            {#if loan.expectedReturnDate}
              Retour annoncé le {formatDateDayMonthShort(
                loan.expectedReturnDate,
              )}.
            {:else}
              Aucune date de retour annoncée.
            {/if}
          </p>
        {:else}
          <p class="text-base-content/70 text-sm">
            La date de retour initialement prévue est le {formatDateDayMonthShort(
              loan.endDate,
            )}. Indiquez la date à laquelle vous pensez le rendre : elle bloque
            la disponibilité jusqu'à cette date, sans modifier la date initiale.
          </p>
          <div class="mt-3 flex flex-wrap items-end gap-2">
            <label class="input flex-1">
              <span class="label"><Calendar size={16} /> Date annoncée</span>
              <input
                bind:this={announceEl}
                type="date"
                class="grow"
                bind:value={announceDate}
                min={minAnnounceDate}
                disabled={announceSaving}
              />
            </label>
            <button
              class="btn btn-primary btn-sm"
              onclick={saveAnnouncement}
              disabled={!announceValid || !announceDirty || announceSaving}
            >
              {#if announceSaving}
                <span class="loading loading-sm loading-spinner"></span>
              {:else}
                <CalendarClock size={16} />
              {/if}
              {toInputDate(loan.expectedReturnDate)
                ? "Ajuster la date annoncée"
                : "Annoncer le retour"}
            </button>
          </div>
          {#if !announceValid}
            <p class="text-warning mt-2 text-sm">
              La date doit être postérieure au {formatDateDayMonthShort(
                loan.endDate,
              )} et au moins aujourd'hui.
            </p>
          {/if}
        {/if}
      </div>
    </div>
  {/if}

  {#if impactedLoans.length > 0}
    <div class="card bg-base-100 max-sm:card-xs shadow-sm">
      <div class="card-body">
        <h2 class="card-title mb-2">
          <AlertTriangle size={20} />
          Réservations impactées
        </h2>
        <p class="text-base-content/70 mb-3 text-sm">
          Ces réservations chevauchent la période pendant laquelle le matériel
          reste sorti. La quantité indiquée est celle en conflit avec votre
          prolongation. Prévenez leurs responsables.
        </p>
        <div class="space-y-2">
          {#each impactedLoans as impacted (impacted.loan.id)}
            {@const impactedPhase = getLoanPhaseConfig(impacted.loan)}
            <div class="border-base-200 rounded-box border p-3">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span class="flex items-center gap-1 font-medium">
                  <User size={16} />
                  {impacted.loan.responsibleName || "Responsable inconnu"}
                </span>
                <span class="badge badge-sm {impactedPhase.badgeClass}">
                  {impactedPhase.label}
                </span>
                <span class="flex items-center gap-1 text-sm opacity-70">
                  <Calendar size={16} />
                  {formatDateDayMonthShort(impacted.loan.startDate)} -
                  {formatDateDayMonthShort(impacted.loan.endDate)}
                </span>
              </div>
              <div class="mt-2 flex flex-wrap gap-1">
                {#each impacted.items as item (item.materielId)}
                  <span class="badge badge-soft">
                    {item.materielName}
                    <span class="badge badge-sm">× {item.quantity}</span>
                  </span>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    </div>
  {/if}

  <!-- N1 contenu : déclaration -->
  <div class="card bg-base-100 max-sm:card-xs shadow-sm">
    <div class="card-body">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 class="card-title">
          <Package size={20} />
          Matériels empruntés
        </h2>
      </div>

      <!-- Groupes par type, tout déplié (lecture comme déclaration) -->
      <div class="flex flex-wrap gap-3">
        {#each groupedReturns as group (group.type)}
          <MaterielTypeGroup type={group.type} count={group.items.length}>
            {#snippet headerRight()}
              {#if !isReadOnly}
                {@const undeclared = group.items.filter(
                  (item) => !isRowDeclared(item),
                ).length}
                {#if undeclared === 0}
                  <span class="badge badge-success gap-1">
                    <Check size={12} />
                    Conforme
                  </span>
                {:else}
                  <span class="badge badge-warning"
                    >{undeclared} à déclarer</span
                  >
                  <button
                    class="btn btn-ghost text-success btn-sm ms-auto"
                    onclick={() =>
                      (confirmGroup = { type: group.type, rows: group.items })}
                    title="Attester les rangées non déclarées du groupe"
                  >
                    <Check size={12} />
                    tout est ok
                  </button>
                {/if}
              {/if}
            {/snippet}

            {#each group.items as item (item.materielId)}
              <LoanItemReadRow
                name={item.materielName}
                quantity={item.quantity}
                type={item.materielType}
              >
                {#snippet children()}
                  {#if isReadOnly}
                    <!-- Lecture seule : l'état enregistré en badges -->
                    {#if item.brokenQuantity > 0}
                      <div class="badge badge-warning gap-1">
                        <AlertTriangle size={12} />
                        À réparer : {item.brokenQuantity}
                      </div>
                    {/if}
                    {#if item.lostQuantity > 0}
                      <div class="badge badge-error gap-1">
                        <X size={12} />
                        Manquant : {item.lostQuantity}
                      </div>
                    {/if}
                    {#if item.quantity - item.lostQuantity - item.brokenQuantity > 0}
                      <div class="badge badge-success gap-1">
                        <Check size={12} />
                        OK : {item.quantity -
                          item.lostQuantity -
                          item.brokenQuantity}
                      </div>
                    {/if}
                  {:else}
                    <!-- Deux toggles exclusifs, toujours actifs, en bout de
                       lecture : « Un problème » pilote le panneau (plein
                       tant qu'il est ouvert ou déclaré — re-click
                       inopérant à valeurs saisies), « Ok ×N » atteste le
                       cas nominal (re-click décoche) et passe par une
                       confirmation pour retirer un problème déclaré. -->
                    <div class="flex items-center gap-2">
                      <button
                        class="btn btn-sm {item.panelOpen
                          ? 'btn-warning'
                          : 'btn-outline btn-warning'}"
                        type="button"
                        aria-pressed={item.panelOpen}
                        title={problemOf(item) > 0
                          ? "Problème déclaré : « retirer le problème » dans le panneau pour l'annuler"
                          : "Déclarer des exemplaires manquants ou à réparer"}
                        onclick={() => toggleProblem(item)}
                      >
                        <AlertTriangle size={16} />
                        Un problème
                      </button>
                      <button
                        class="btn btn-sm {item.okChecked
                          ? 'btn-success'
                          : 'btn-outline btn-success'}"
                        type="button"
                        aria-pressed={item.okChecked}
                        title={problemOf(item) > 0
                          ? "Retirera le problème déclaré et attestera la ligne intacte"
                          : "Attester que tout est revenu intact"}
                        onclick={() => toggleOk(item)}
                      >
                        <Check size={16} />
                        Ok{item.quantity > 1 ? ` ×${item.quantity}` : ""}
                      </button>
                    </div>
                  {/if}
                {/snippet}
                {#snippet details()}
                  {#if !isReadOnly && item.panelOpen}
                    <!-- Panneau problème : les valeurs font foi — la rangée
                       est déclarée dès qu'une valeur est saisie. -->
                    <div
                      class="border-warning/40 mt-1 border-t border-dashed pt-2"
                    >
                      {#if item.quantity === 1}
                        <!-- Une unité : deux bascules suffisent (recliquer
                           la valeur active la démarque). -->
                        <div class="flex flex-wrap items-center gap-1">
                          <button
                            class="btn btn-sm {item.brokenQuantity > 0
                              ? 'btn-warning'
                              : 'btn-outline btn-warning'}"
                            type="button"
                            aria-label="À réparer"
                            onclick={() => setTri(item, "broken")}
                          >
                            <AlertTriangle size={16} />
                            À réparer
                          </button>
                          <button
                            class="btn btn-sm {item.lostQuantity > 0
                              ? 'btn-error'
                              : 'btn-outline btn-error'}"
                            type="button"
                            aria-label="Manquant"
                            onclick={() => setTri(item, "lost")}
                          >
                            <X size={16} />
                            Manquant
                          </button>
                        </div>
                      {:else}
                        <!-- Sélection au focus (frappe = remplacement),
                           steppers masqués (.qty-input) ; la somme est
                           plafonnée par onQty. -->
                        <div class="grid grid-cols-2 gap-2">
                          <label class="input">
                            <span class="label border-base-300 border-r pr-2"
                              >Manquants</span
                            >
                            <input
                              type="number"
                              class="qty-input w-8 text-center font-semibold tabular-nums"
                              inputmode="numeric"
                              autocomplete="off"
                              min="0"
                              max={item.quantity}
                              value={item.lostQuantity}
                              aria-label="Quantité manquante"
                              onfocus={(e) => e.currentTarget.select()}
                              oninput={(e) =>
                                onQty(
                                  item,
                                  "lost",
                                  parseInt(e.currentTarget.value),
                                )}
                            />
                          </label>
                          <label class="input">
                            <span class="label border-base-300 border-r pr-2"
                              >À réparer</span
                            >
                            <input
                              type="number"
                              class="qty-input w-8 text-center font-semibold tabular-nums"
                              inputmode="numeric"
                              autocomplete="off"
                              min="0"
                              max={item.quantity}
                              value={item.brokenQuantity}
                              aria-label="Quantité à réparer"
                              onfocus={(e) => e.currentTarget.select()}
                              oninput={(e) =>
                                onQty(
                                  item,
                                  "broken",
                                  parseInt(e.currentTarget.value),
                                )}
                            />
                          </label>
                        </div>
                      {/if}
                      {#if problemOf(item) > 0}
                        <div
                          class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1"
                        >
                          <button
                            class="link link-hover text-base-content/60 text-xs"
                            type="button"
                            onclick={() => retractProblem(item)}
                          >
                            retirer le problème
                          </button>
                          <button
                            class="link text-warning ms-auto text-xs"
                            type="button"
                            onclick={focusNotes}
                          >
                            préciser dans les notes
                          </button>
                        </div>
                      {/if}
                    </div>
                  {/if}
                {/snippet}
              </LoanItemReadRow>
            {/each}
          </MaterielTypeGroup>
        {/each}
      </div>

      {#if !isReadOnly && undeclaredCount > 0}
        <p class="text-base-content/70 mt-3 text-sm">
          {undeclaredCount}
          matériel{undeclaredCount > 1 ? "s" : ""}
          {undeclaredCount > 1 ? "restent" : "reste"} à déclarer.
        </p>
      {/if}

      <!-- Notes de retour -->
      <fieldset class="fieldset mt-4">
        <legend class="fieldset-legend">Notes de retour (optionnel)</legend>
        {#if isReadOnly}
          <!-- Mode lecture seule -->
          {#if returnNotes}
            <div class="alert">
              <p class="whitespace-pre-wrap">{returnNotes}</p>
            </div>
          {:else}
            <p class="text-sm italic opacity-50">Aucune note</p>
          {/if}
        {:else}
          <!-- Mode édition -->
          <textarea
            class="textarea-bordered textarea w-full"
            rows="2"
            bind:value={returnNotes}
            bind:this={notesEl}
            placeholder="Remarques sur l'état du matériel, problèmes constatés…"
            maxlength="500"
            disabled={saving}></textarea>
        {/if}
      </fieldset>
    </div>
  </div>
</div>

<!-- Confirmation du retour anticipé -->
{#if showEarlyReturnModal}
  <ConfirmModal
    isOpen={showEarlyReturnModal}
    title="Retour anticipé"
    message={`La date de fin de l'emprunt est prévue pour le ${formatDateDayMonthShort(loan.endDate)}. Vous confirmez ce retour anticipé ?`}
    variant="warning"
    confirmLabel="Confirmer le retour"
    onConfirm={confirmSubmit}
    onCancel={() => (showEarlyReturnModal = false)}
  />
{/if}

<!-- Clôture sans retour : le prêt n'a pas eu lieu -->
{#if showNonOccurrenceConfirm}
  <ConfirmModal
    isOpen={showNonOccurrenceConfirm}
    title="Emprunt non effectué"
    message="Le prêt n'a pas eu lieu : aucun matériel n'a été retiré, le stock est libéré et la réservation sera annulée. Cette action est irréversible."
    variant="danger"
    confirmLabel="Clôturer l'emprunt"
    onConfirm={confirmNonOccurrence}
    onCancel={() => (showNonOccurrenceConfirm = false)}
  />
{/if}

<!-- Attestation groupée : un geste conscient par type -->
{#if confirmGroup}
  <ConfirmModal
    isOpen={!!confirmGroup}
    title="Vérification du groupe"
    message={`Vous confirmez avoir vérifié qu'il ne manque rien dans le groupe « ${getMaterielTypeConfig(confirmGroup.type).label} » ?`}
    variant="warning"
    confirmLabel="Oui"
    cancelLabel="Non, pas vraiment"
    onConfirm={() => {
      if (!confirmGroup) return;
      markRowsOk(confirmGroup.rows);
      confirmGroup = null;
    }}
    onCancel={() => (confirmGroup = null)}
  />
{/if}

<!-- « Ok » sur une ligne avec problème : confirmation qui efface -->
{#if confirmOkRow}
  <ConfirmModal
    isOpen={!!confirmOkRow}
    title="Attester « Ok » avec un problème déclaré ?"
    message={`« ${confirmOkRow.materielName} » : ${problemSummary(confirmOkRow)}. Attester « Ok » retirera ce problème — la ligne redevient intacte.`}
    variant="warning"
    confirmLabel="Oui, tout est revenu"
    cancelLabel="Non, garder le problème"
    onConfirm={confirmOk}
    onCancel={() => (confirmOkRow = null)}
  />
{/if}
