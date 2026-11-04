<script lang="ts">
  import { RefreshCw } from "@lucide/svelte";

  interface Props {
    message: string;
    retrying?: boolean;
    onRetry: () => void;
  }

  let { message, retrying = false, onRetry }: Props = $props();
</script>

<div class="alert alert-warning max-md:alert-vertical">
  <RefreshCw class="size-5 shrink-0" />
  <div class="grow">{message}</div>
  <button
    type="button"
    class="btn btn-sm"
    onclick={onRetry}
    disabled={retrying}
  >
    {#if retrying}
      <span class="loading loading-spinner loading-xs"></span>
    {/if}
    Réessayer
  </button>
</div>
