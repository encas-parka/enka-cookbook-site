<script lang="ts">
  import { route } from "$lib/router";
  import { CalendarClock, Package } from "@lucide/svelte";

  /**
   * Barre de section matériel : Inventaire / Réservation. Même chrome que
   * `EventTabs` (accent), rendue au-dessus de la rangée pour que le panneau
   * et le cadre de contenu ne décalent jamais les onglets.
   */

  let { teamId }: { teamId: string } = $props();

  const activeIndex = $derived(
    route.pathname?.startsWith("/dashboard/loans") ? 1 : 0,
  );
</script>

<div class="px-4 py-2 print:hidden">
  <div class="rounded-box bg-accent/10 px-2 py-1">
    <div class="tabs flex-wrap justify-center">
      <a
        class="tab rounded-box font-medium {activeIndex === 0
          ? 'bg-accent/30 text-base-content/80 font-bold'
          : 'text-accent'}"
        href="/dashboard/materiel/{teamId}"
      >
        <Package class="me-1 size-4" />
        Inventaire
      </a>
      <a
        class="tab rounded-box font-medium {activeIndex === 1
          ? 'bg-accent/30 text-base-content/80 font-bold'
          : 'text-accent'}"
        href="/dashboard/loans/{teamId}"
      >
        <CalendarClock class="me-1 size-4" />
        Réservation
      </a>
    </div>
  </div>
</div>
