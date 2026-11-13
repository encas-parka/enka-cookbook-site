<script lang="ts">
  /**
   * Carte d'une réservation : statut, identité, dates, items et actions
   * contextuelles. La carte n'est pas cliquable : chaque action porte son
   * propre geste.
   */
  import {
    AlertCircle,
    Calendar,
    CalendarClock,
    Check,
    CheckCircle,
    ClipboardList,
    ClipboardPen,
    ClockArrowUp,
    ClockFading,
    Download,
    Ellipsis,
    Link,
    Pencil,
    Trash2,
    User,
    X,
  } from "@lucide/svelte";
  import type { Component } from "svelte";
  import type {
    EnrichedMaterielLoan,
    MaterielLoanItem,
  } from "$lib/types/materiel.types";
  import { formatDateDayMonthShort } from "$lib/utils/date-helpers";
  import { navigate } from "$lib/router";
  import { materielStore } from "$lib/stores/MaterielStore.svelte";
  import { shareOrDownload } from "$lib/utils/share-utils";
  import {
    getLoanEditPolicy,
    getLoanPhase,
    type LoanPhase,
  } from "$lib/utils/loan-lifecycle";
  import { getLoanPhaseConfig } from "$lib/utils/materiel.utils";

  interface Props {
    loan: EnrichedMaterielLoan;
    onAccept?: (loanId: string) => void;
    onCancel?: (loanId: string) => void;
    onDelete?: (loanId: string) => void;
    /** Ouvre le dossier (modifier / consulter). */
    onEdit?: (loanId: string) => void;
    /** Ouvre le dossier sur la vue réservation (repli : `onEdit`). */
    onViewReservation?: (loanId: string) => void;
    /** Ouvre la fiche de retour du dossier. */
    onReturn?: (loanId: string) => void;
    /** Ouvre le dossier sur la vue réservation, dates ajustables. */
    onAdjustReturn?: (loanId: string) => void;
    /** Ouvre la fiche de retour sur le geste d'annonce. */
    onAnnounceLate?: (loanId: string) => void;
  }

  let {
    loan,
    onAccept,
    onCancel,
    onDelete,
    onEdit,
    onViewReservation,
    onReturn,
    onAdjustReturn,
    onAnnounceLate,
  }: Props = $props();

  const policy = $derived(getLoanEditPolicy(loan));
  const phase = $derived<LoanPhase>(getLoanPhase(loan));
  const phaseConfig = $derived(getLoanPhaseConfig(loan));

  const PhaseIcon = $derived.by(() => {
    switch (phase) {
      case "asked":
        return AlertCircle;
      case "upcoming":
        return ClockArrowUp;
      case "in_progress":
        return ClockFading;
      case "late":
        return AlertCircle;
      case "returned":
        return CheckCircle;
      case "canceled":
        return X;
    }
  });

  const dateClass = $derived(
    phase === "late"
      ? "text-error"
      : phase === "in_progress"
        ? "text-accent"
        : phase === "upcoming"
          ? "text-info"
          : "",
  );

  interface CardAction {
    label: string;
    icon: Component<{ size?: number }>;
    run?: (loanId: string) => void;
    class: string;
  }

  const actions = $derived.by((): CardAction[] => {
    const list: CardAction[] = [];

    if (phase === "asked") {
      if (onAccept) {
        list.push({
          label: "Confirmer",
          icon: Check,
          run: onAccept,
          class: "btn-success",
        });
      }
      if (onCancel) {
        list.push({
          label: "Retirer",
          icon: X,
          run: onCancel,
          class: "btn-outline btn-error",
        });
      }
      const viewReservation = onViewReservation ?? onEdit;
      if (viewReservation) {
        list.push({
          label: "Voir la réservation",
          icon: ClipboardPen,
          run: viewReservation,
          class: "btn-outline",
        });
      }
    } else if (phase === "upcoming") {
      if (onEdit) {
        list.push({
          label: "Modifier",
          icon: Pencil,
          run: onEdit,
          class: "btn-primary",
        });
      }
      if (onCancel) {
        list.push({
          label: "Annuler",
          icon: X,
          run: onCancel,
          class: "btn-outline btn-error",
        });
      }
    } else if (phase === "in_progress" || phase === "late") {
      if (policy.canCancel) {
        if (onEdit) {
          list.push({
            label: "Modifier",
            icon: Pencil,
            run: onEdit,
            class: "btn-primary",
          });
        }
        if (onCancel) {
          list.push({
            label: "Annuler",
            icon: X,
            run: onCancel,
            class: "btn-outline btn-error",
          });
        }
      }
      if (onReturn) {
        list.push({
          label: "Fiche de retour",
          icon: ClipboardPen,
          run: onReturn,
          class: policy.canCancel ? "" : "btn-primary",
        });
      }
      if (!policy.canCancel && policy.canEditEndDate && onAdjustReturn) {
        list.push({
          label: "Ajuster la date de retour",
          icon: CalendarClock,
          run: onAdjustReturn,
          class: "",
        });
      }
      if (!policy.canCancel && phase === "late" && onAnnounceLate) {
        list.push({
          label: "Annoncer un retour tardif",
          icon: CalendarClock,
          run: onAnnounceLate,
          class: "btn-warning",
        });
      }
      if (phase === "late") {
        const viewReservation = onViewReservation ?? onEdit;
        if (viewReservation) {
          list.push({
            label: "Voir la réservation",
            icon: ClipboardPen,
            run: viewReservation,
            class: "btn-outline",
          });
        }
      }
    } else if (phase === "returned") {
      if (onReturn) {
        list.push({
          label: "Voir la fiche de retour",
          icon: ClipboardList,
          run: onReturn,
          class: "",
        });
      }
      const viewReservation = onViewReservation ?? onEdit;
      if (viewReservation) {
        list.push({
          label: "Voir la réservation",
          icon: ClipboardPen,
          run: viewReservation,
          class: "btn-outline",
        });
      }
    } else if (phase === "canceled") {
      const viewReservation = onViewReservation ?? onEdit;
      if (viewReservation) {
        list.push({
          label: "Voir la réservation",
          icon: ClipboardPen,
          run: viewReservation,
          class: "",
        });
      }
    }

    return list;
  });

  const showExport = $derived(phase !== "asked" && phase !== "canceled");

  function getBadgeClass(item: MaterielLoanItem): string {
    if (phase !== "returned") return "";

    const lost = item.lostQuantity || 0;
    const broken = item.brokenQuantity || 0;
    const totalIssues = lost + broken;
    const ok = item.quantity - totalIssues;

    if (ok === 0) return "badge-error";
    if (totalIssues > 0) return "badge-warning";
    return "badge-success";
  }

  function handleExport() {
    const markdown = materielStore.exportLoanToMarkdown(loan.id);
    if (!markdown) return;
    const slug = (loan.responsibleName ?? "reservation")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    shareOrDownload(markdown, `${slug}-reservation.md`, "Réservation exportée");
  }
</script>

<div
  class="card border-base-200 bg-base-100 max-sm:card-sm border text-left shadow-sm"
>
  <div class="card-body gap-3 py-3">
    <!-- Ligne 1 : identité, dates et statut -->
    <div
      class="mb-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-base"
    >
      <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <div class="flex items-center gap-1">
          <User size={16} />
          <span>{loan.responsibleName}</span>
        </div>

        {#if loan.eventId && loan.eventName}
          <button
            class="badge badge-soft badge-primary gap-1"
            onclick={() => navigate(`/event/${loan.eventId}`)}
            title="Voir l'événement"
          >
            <Link size={12} />
            {loan.eventName}
          </button>
        {/if}

        <div class="flex items-center gap-1 {dateClass} font-bold">
          <Calendar size={16} />
          <span>
            {formatDateDayMonthShort(loan.startDate)} - {formatDateDayMonthShort(
              loan.endDate,
            )}
          </span>
        </div>

        {#if phase === "returned" && loan.returnedAt}
          <span class="text-base-content/60 text-sm">
            Retourné le {formatDateDayMonthShort(loan.returnedAt)}
          </span>
        {/if}
      </div>

      <span class="badge {phaseConfig.badgeClass} ms-auto h-auto gap-1 py-1">
        <PhaseIcon size={12} />
        {phaseConfig.label}
      </span>
    </div>

    <!-- Annexes : notes libres et notes de retour -->
    {#if loan.notes || loan.returnNotes}
      <div class="flex flex-col gap-2">
        {#if loan.notes}
          <div class="text-base-content/60 text-sm italic">"{loan.notes}"</div>
        {/if}
        {#if loan.returnNotes}
          <div class="bg-warning/10 text-warning rounded p-2 text-sm">
            <strong>Retour :</strong>
            {loan.returnNotes}
          </div>
        {/if}
      </div>
    {/if}

    <!-- Ligne 2 : matériels -->
    <div class="flex flex-wrap gap-2">
      {#each loan.materielItems as m (m.materielId)}
        <span class="badge badge-soft h-auto {getBadgeClass(m)}">
          <span>{m.materielName}</span>
          <span class="badge badge-sm">× {m.quantity}</span>
        </span>
      {/each}
    </div>

    <!-- Ligne 3 : actions -->
    <div class="mt-2 flex flex-wrap justify-end gap-2">
      {#if showExport}
        <button
          class="btn btn-outline btn-primary btn-sm"
          onclick={handleExport}
          title="Exporter en Markdown"
          aria-label="Exporter en Markdown"
        >
          <Download size={16} />
        </button>
      {/if}

      {#each actions as action (action.label)}
        <button
          class="btn btn-sm {action.class}"
          onclick={() => action.run?.(loan.id)}
          title={action.label}
        >
          <action.icon size={16} />
          <span>{action.label}</span>
        </button>
      {/each}

      {#if policy.canDelete && onDelete}
        <details class="dropdown dropdown-end">
          <summary
            class="btn btn-ghost btn-sm"
            aria-label="Autres actions"
            title="Autres actions"
          >
            <Ellipsis size={16} />
          </summary>
          <ul
            class="menu dropdown-content bg-base-100 rounded-box z-10 w-52 p-2 shadow"
          >
            <li>
              <button class="text-error" onclick={() => onDelete?.(loan.id)}>
                <Trash2 size={16} />
                Supprimer
              </button>
            </li>
          </ul>
        </details>
      {/if}
    </div>
  </div>
</div>
