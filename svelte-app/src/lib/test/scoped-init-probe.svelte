<script lang="ts">
  import { createScopedInit } from "$lib/utils/scoped-init.svelte";
  import type { InitVerdict } from "$lib/stores/init-verdict";

  interface Props {
    scopeKey?: string | null;
    init: (key: string) => Promise<InitVerdict>;
    retry: (key: string) => Promise<InitVerdict>;
  }

  let {
    scopeKey = $bindable<string | null>(null),
    init,
    retry,
  }: Props = $props();

  const scoped = createScopedInit({
    key: () => scopeKey,
    init: (key) => init(key),
    retry: (key) => retry(key),
  });
</script>

<output data-testid="done">{scoped.doneFor ?? ""}</output>
<output data-testid="failed">{scoped.failedFor ?? ""}</output>
<button
  type="button"
  data-testid="retry"
  disabled={scoped.retrying}
  onclick={() => scoped.retry()}
>
  Réessayer
</button>
