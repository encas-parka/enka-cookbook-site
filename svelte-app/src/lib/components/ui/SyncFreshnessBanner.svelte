<script lang="ts">
  import { CloudOff } from "@lucide/svelte";
  import { syncFreshnessStore } from "$lib/stores/SyncFreshnessStore.svelte";

  const visible = $derived(syncFreshnessStore.isStale);

  function formatClock(timestamp: number): string {
    const date = new Date(timestamp);
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
  }

  const syncTime = $derived(
    syncFreshnessStore.lastSyncAt === null
      ? null
      : formatClock(syncFreshnessStore.lastSyncAt),
  );
</script>

{#if visible && syncTime}
  <div
    class="alert alert-warning alert-soft mx-auto flex w-fit items-center gap-2 px-3 py-1 text-sm shadow-sm"
    role="status"
    aria-live="polite"
  >
    <CloudOff size={14} />
    <span>Données du cache — dernière synchro : {syncTime}</span>
  </div>
{/if}
