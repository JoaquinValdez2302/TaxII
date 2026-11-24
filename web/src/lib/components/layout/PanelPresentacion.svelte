<script lang="ts">
  import { CarFront, Route } from '@lucide/svelte';
</script>

<section
  class="relative hidden flex-col justify-between overflow-hidden bg-slate-950 p-10 text-slate-50 lg:flex"
  aria-label="Presentación de TaxII"
>
  <div
    class="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(56,189,248,0.28),transparent_55%),radial-gradient(circle_at_bottom_right,rgba(99,102,241,0.28),transparent_50%)]"
  ></div>
  <div class="relative flex items-center gap-3">
    <span class="flex size-11 items-center justify-center rounded-xl bg-white/10 backdrop-blur">
      <Route class="size-6" aria-hidden="true" />
    </span>
    <span class="text-lg font-semibold tracking-tight">TaxII</span>
  </div>

  <div class="relative max-w-md space-y-4">
    <h1 class="text-4xl font-semibold leading-tight tracking-tight">
      Viajes compartidos, coordinados en tiempo real.
    </h1>
    <p class="text-slate-300">
      Pasajeros, choferes y operadores en una sola plataforma. Este cliente web se conecta a la API
      de TaxII y respeta los roles definidos por el servidor.
    </p>
  </div>

  <div class="relative flex items-center gap-3 text-sm text-slate-300">
    <CarFront class="size-5" aria-hidden="true" />
    <span>Programación IV · Frontend F0</span>
  </div>
</section>
