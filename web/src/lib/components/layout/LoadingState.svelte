<script lang="ts">
  type Props = {
    mensaje?: string;
    descripcion?: string;
  };

  let { mensaje = 'Cargando…', descripcion = 'Estamos preparando la información.' }: Props =
    $props();
</script>

<div
  class="flex min-h-[50vh] flex-col items-center justify-center gap-3 px-4 text-center"
  role="status"
>
  <span
    class="size-8 animate-spin rounded-full border-2 border-muted border-t-primary"
    aria-hidden="true"
  ></span>
  <div>
    <p class="text-sm font-medium">{mensaje}</p>
    <p class="text-sm text-muted-foreground">{descripcion}</p>
  </div>
</div>
