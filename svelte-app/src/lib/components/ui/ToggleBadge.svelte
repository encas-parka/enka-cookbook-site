<script lang="ts">
  interface Props {
    checked: boolean;
    label: string;
    /** Valeur métier exposée en `data-value` sur la checkbox (sélecteur de test). */
    value?: string;
    disabled?: boolean;
    onchange: () => void;
  }

  let { checked, label, value, disabled = false, onchange }: Props = $props();
</script>

<label
  class={[
    `badge badge-sm badge-secondary cursor-pointer gap-2 ${checked ? "" : "badge-soft border-secondary/40 hover:badge-soft "}`,
    { "opacity-50": disabled },
  ]}
>
  <span>{label}</span>
  <input
    type="checkbox"
    class="checkbox checkbox-xs bg-base-100"
    data-value={value}
    {checked}
    {onchange}
    {disabled}
  />
</label>
