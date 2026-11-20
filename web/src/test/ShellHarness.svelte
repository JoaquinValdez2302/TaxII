<script lang="ts">
  import AppShell from '$lib/components/layout/AppShell.svelte';
  import type { Usuario } from '$lib/api/tipos.js';

  let { usuario }: { usuario: Usuario } = $props();
</script>

<AppShell {usuario} onSalir={() => {}}>
  <p>Contenido del panel</p>
</AppShell>
