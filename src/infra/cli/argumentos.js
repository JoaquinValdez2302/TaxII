/**
 * Detecta que `npm run` perdió el separador `--` y las banderas nunca llegaron al script.
 *
 * En PowerShell `npm` no es el ejecutable sino el envoltorio `npm.ps1`, que reenvía los
 * argumentos con `$args`; PowerShell trata un `--` suelto como su propio marcador de
 * fin-de-parámetros y lo saca antes de que npm lo vea. Sin separador, npm parsea cada
 * `--xxx` como una clave de configuración propia y al script sólo le reenvía lo que no
 * reclamó: los valores pelados, sin el nombre de su opción.
 *
 * El valor de la bandera ya es irrecuperable en ese punto, así que lo único correcto es
 * cortar con una explicación. La señal más confiable no son los posicionales sino el
 * entorno: npm deja cada bandera que se comió como `npm_config_<nombre>`. Eso también
 * atrapa las banderas sin valor, que no dejan ningún posicional detrás; sin esa parte,
 * `npm run carga -- --ayuda` en PowerShell arrancaría una medición de 500 choferes en
 * lugar de imprimir la ayuda.
 */
export function exigirBanderasCompletas({ opciones, posicionales = [], invocacionDirecta }) {
  const comidas = opciones.filter(
    (nombre) =>
      `npm_config_${nombre}` in process.env ||
      `npm_config_${nombre.replaceAll('-', '_')}` in process.env,
  );

  if (comidas.length === 0 && posicionales.length === 0) return;

  console.error('Las banderas no llegaron al script.');
  console.error('');
  if (comidas.length > 0) {
    console.error(`  npm se quedó con: ${comidas.map((n) => `--${n}`).join(' ')}`);
  }
  if (posicionales.length > 0) {
    console.error(`  Llegaron sueltos: ${posicionales.join(' ')}`);
  }
  console.error('');

  if (comidas.length > 0) {
    console.error('El separador `--` de `npm run` se perdió por el camino. Pasa en PowerShell,');
    console.error('donde `npm` es el envoltorio `npm.ps1` y PowerShell saca el `--` antes de que');
    console.error('npm lo vea; npm entonces interpreta las banderas como configuración suya.');
    console.error('');
    console.error('Corré el script directo. Funciona igual en PowerShell, cmd y bash:');
  } else {
    console.error('Las opciones se pasan por nombre, no por posición. Así:');
  }

  console.error('');
  console.error(`  ${invocacionDirecta}`);
  process.exit(1);
}
