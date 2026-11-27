<script lang="ts">
  import {
    WifiOff,
    Lock,
    PencilLine,
    CloudOff,
    CircleAlert,
    RadioOff,
  } from "@lucide/svelte";
  import { statusBarStore } from "$lib/stores/StatusBarStore.svelte";

  // --- Lock state (réactif) ---
  const lockStatus = $derived(statusBarStore.lockStatus);

  // --- Connectivité (réactive) : projection de `presence`, qui possède
  // l'évidence (SSE, réponses HTTP, verdicts de passe, sonde). ---
  const status = $derived(statusBarStore.status);

  // --- Affichage prioritaire : expired > offline > serveur inaccessible >
  // temps réel indisponible > lock by other > lock by me (les remèdes
  // diffèrent — se ré-authentifier ≠ attendre le réseau ≠ réessayer ≠
  // recharger le direct). « connected » est silencieux. ---
  type StatusEntry = {
    variant: "warning" | "info";
    icon: typeof WifiOff;
    label: string;
  };

  const activeStatus = $derived.by<StatusEntry | null>(() => {
    if (status === "expired") {
      return {
        variant: "warning",
        icon: CircleAlert,
        label: "Session expirée",
      };
    }

    if (status === "offline") {
      return { variant: "warning", icon: WifiOff, label: "Hors ligne" };
    }

    if (status === "unreachable") {
      return {
        variant: "warning",
        icon: CloudOff,
        label: "Serveur indisponible",
      };
    }

    if (status === "realtime-down") {
      return {
        variant: "warning",
        icon: RadioOff,
        label: "Temps réel indisponible",
      };
    }

    const lock = lockStatus;
    if (!lock) return null;

    if (lock.type === "locked-by-other") {
      return {
        variant: "warning",
        icon: Lock,
        label: `Édition par ${lock.userName}`,
      };
    }

    if (lock.type === "locked-by-me") {
      return {
        variant: "info",
        icon: PencilLine,
        label: "Édition en cours",
      };
    }

    return null;
  });

  const colorClasses = $derived(
    activeStatus?.variant === "warning"
      ? "bg-warning/90 text-warning-content"
      : "bg-info/80 text-info-content",
  );
</script>

{#if activeStatus}
  <div
    class="fixed right-1 bottom-[calc(var(--dock-h)+0.25rem)] z-50 flex items-center gap-2 rounded-lg px-2 py-1 shadow-lg transition-all duration-300 {colorClasses}"
    role="status"
    aria-live="polite"
  >
    <activeStatus.icon size={14} />
    <span class="text-sm font-medium">{activeStatus.label}</span>
  </div>
{/if}
