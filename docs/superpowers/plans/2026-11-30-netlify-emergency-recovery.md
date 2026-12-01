# Netlify Emergency Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restaurar sin costo inicial `lamanitodelvegano.cl` como catálogo y tienda con el carrito, checkout y opción WhatsApp existentes.

**Architecture:** Desplegar en Netlify Free una copia aislada del último commit comprobado en producción, conectada al Supabase canónico restaurado. Validar primero una URL de vista previa y cambiar DNS solo después de superar las pruebas de catálogo, carrito, checkout y seguridad.

**Tech Stack:** Next.js 16.2.9, React 19.2.4, Node.js 24, Supabase, Netlify Next.js/OpenNext adapter, Mercado Pago, Flow, WhatsApp Cloud/wa.me.

**Spec:** `docs/superpowers/specs/2026-11-30-netlify-emergency-recovery-design.md`

## Global Constraints

- Presupuesto inicial: USD 0; no activar planes, recargas ni complementos pagados.
- Reutilizar exclusivamente Supabase `adrydqvahzqjbgtcvlay`; no crear otra base de datos o catálogo.
- Usar como base `09a19e7d0ee2f6df5a58eaeb0ffae103729b2651`, el último commit de producción observado como READY.
- No modificar ni publicar el checkout sucio `codex/omnichannel-admin-baseline-v1`.
- Nunca imprimir, registrar o confirmar en Git valores de secretos.
- No cambiar DNS antes de que la vista previa pase todas las verificaciones.
- Preservar Vercel, el VPS y los registros DNS no web para poder revertir.
- Netlify Free debe permanecer con recarga automática desactivada y límite duro.

## Review Focus

- Carrito con navegación entre catálogo, producto y checkout: debe conservar ítems y cantidades sin duplicarlos.
- Precio o total manipulado en el navegador: el servidor debe recalcular desde Supabase antes de crear el pedido.
- Supabase pausado, incompleto o con esquema incompatible: el checkout debe bloquear escrituras y mostrar error seguro.
- Falta o error de un proveedor de pago: el pedido no debe perderse ni producir cobros duplicados.
- Cambio DNS parcial o certificado pendiente: el dominio anterior debe seguir recuperable y los registros de correo deben permanecer intactos.

---

### Task 1: Crear un entorno aislado y sellar la línea base

**Files:**
- Read: `package.json`
- Read: `package-lock.json`
- Read: `.env.example`
- Read: `vercel.json`
- Create later in worktree: `docs/operations/2026-11-30-netlify-emergency-recovery-result.md`

**Interfaces:**
- Consumes: repositorio `C:\Users\usuario\Documents\experto en integraciones\site-lamanitodelvegano` y commit `09a19e7d0ee2f6df5a58eaeb0ffae103729b2651`.
- Produces: worktree limpio `C:\Users\usuario\Documents\ChatGPT\conectar web\lamanitodelvegano-netlify-recovery` con SHA registrado y sin secretos.

- [ ] **Step 1: Invocar `superpowers:using-git-worktrees` y comprobar que el commit existe**

Run: `git cat-file -e '09a19e7d0ee2f6df5a58eaeb0ffae103729b2651^{commit}'`
Expected: exit code `0`.

- [ ] **Step 2: Crear el worktree aislado desde el commit de producción**

Run: `git worktree add "C:\Users\usuario\Documents\ChatGPT\conectar web\lamanitodelvegano-netlify-recovery" 09a19e7d0ee2f6df5a58eaeb0ffae103729b2651`
Expected: el nuevo directorio queda en detached HEAD y el checkout original conserva exactamente su estado.

- [ ] **Step 3: Crear rama de recuperación dentro del worktree**

Run: `git switch -c codex/netlify-emergency-recovery`
Expected: `git branch --show-current` devuelve `codex/netlify-emergency-recovery`.

- [ ] **Step 4: Instalar dependencias reproduciblemente y ejecutar la línea base**

Run: `npm ci`, luego `npm test`, luego `npm run build`.
Expected: instalación desde lockfile y todas las pruebas/build exitosas; si falla la línea base, registrar el error antes de cambiar código.

- [ ] **Step 5: Registrar el estado inicial sin incluir valores de entorno**

Crear `docs/operations/2026-11-30-netlify-emergency-recovery-result.md` con SHA, versiones, comandos y resultados; listar solamente nombres de variables requeridas.

- [ ] **Step 6: Commit de la línea base operativa**

```powershell
git add docs/operations/2026-11-30-netlify-emergency-recovery-result.md
git commit -m "docs: start Netlify emergency recovery"
```

### Task 2: Añadir el contrato mínimo de despliegue Netlify

**Files:**
- Create: `netlify.toml`
- Create: `test/netlify-deployment.test.ts`
- Modify only if missing keys: `.env.example`
- Preserve: `vercel.json`

**Interfaces:**
- Consumes: scripts `npm test` y `npm run build`; Node.js 24.
- Produces: configuración Netlify sin directorio `publish` manual y prueba `netlify-deployment.test.ts` que impide secretos o pérdida accidental de configuración Vercel.

- [ ] **Step 1: Escribir la prueba fallida del contrato Netlify**

Crear `test/netlify-deployment.test.ts` con pruebas que afirmen:

```ts
assert.match(netlifyConfig, /command\s*=\s*["']npm run build["']/)
assert.match(netlifyConfig, /NODE_VERSION\s*=\s*["']24["']/)
assert.doesNotMatch(netlifyConfig, /(SUPABASE_SERVICE_ROLE_KEY|META_APP_SECRET)\s*=\s*["'][^"']+["']/)
assert.ok(existsSync('vercel.json'))
```

- [ ] **Step 2: Ejecutar la prueba y confirmar el fallo esperado**

Run: `node --test test/netlify-deployment.test.ts`
Expected: FAIL porque `netlify.toml` aún no existe.

- [ ] **Step 3: Crear `netlify.toml` mínimo**

Definir `[build] command = "npm run build"` y `[build.environment] NODE_VERSION = "24"`. No fijar `publish`; el adaptador de Next.js debe administrarlo. No copiar secretos.

- [ ] **Step 4: Ejecutar pruebas y build**

Run: `node --test test/netlify-deployment.test.ts`, luego `npm test`, luego `npm run build`.
Expected: PASS y build Next.js exitoso.

- [ ] **Step 5: Commit del contrato de despliegue**

```powershell
git add netlify.toml test/netlify-deployment.test.ts .env.example
git commit -m "chore: add Netlify deployment contract"
```

### Task 3: Restaurar y auditar el Supabase canónico

**Files:**
- Modify: `docs/operations/2026-11-30-netlify-emergency-recovery-result.md`
- No schema changes unless a verified compatibility failure requires a separately reviewed migration.

**Interfaces:**
- Consumes: Supabase project `adrydqvahzqjbgtcvlay`.
- Produces: estado `ACTIVE_HEALTHY`, URL pública confirmada, nombres de claves disponibles y evidencia de tablas/RLS requeridas por catálogo y checkout.

- [ ] **Step 1: Restaurar el proyecto pausado**

Call: Supabase `restore_project(project_id: "adrydqvahzqjbgtcvlay")`.
Expected: restauración aceptada sin creación de un proyecto nuevo ni confirmación de costo.

- [ ] **Step 2: Esperar salud del proyecto con comprobaciones acotadas**

Call: `get_project` cada 10-20 segundos, informando al usuario si supera 60 segundos.
Expected: `status = ACTIVE_HEALTHY`; detenerse ante `INIT_FAILED` o `REMOVED`.

- [ ] **Step 3: Ejecutar auditoría de tablas y asesores**

Listar tablas `public` y ejecutar asesores de seguridad y rendimiento. Verificar, como mínimo, `productos`, `zonas`, `cupones`, `pedidos`, tablas de carrito/checkout usadas por el commit y políticas RLS de lectura pública.

- [ ] **Step 4: Añadir prueba de esquema incompatible al checkout**

En la suite existente, afirmar que un estado de capacidades no reconciliado bloquea la escritura antes de calcular o insertar el pedido y devuelve `SCHEMA_MIGRATION_REQUIRED` o el error seguro equivalente del commit base.

- [ ] **Step 5: Ejecutar la prueba de seguridad del checkout**

Run: `node --test test/repositories.test.ts` o el archivo de prueba correspondiente del commit.
Expected: PASS; si el commit base carece del guard, detenerse y proponer el parche mínimo antes de usar producción.

- [ ] **Step 6: Registrar evidencia sin datos personales ni secretos**

Actualizar el documento operativo con estado, conteos no sensibles, resultado de asesores y cualquier incompatibilidad; no copiar filas de clientes o pedidos.

### Task 4: Crear la vista previa gratuita en Netlify

**Files:**
- Modify: `docs/operations/2026-11-30-netlify-emergency-recovery-result.md`
- Provider state: nuevo sitio Netlify Free enlazado al worktree/repositorio aprobado.

**Interfaces:**
- Consumes: worktree compilable y Supabase `ACTIVE_HEALTHY`.
- Produces: `NETLIFY_PREVIEW_URL`, site ID y lista de nombres de variables presentes por entorno.

- [ ] **Step 1: Autenticar Netlify sin compartir tokens**

Usar el flujo OAuth/dispositivo de Netlify. Si requiere intervención manual, transferir el control únicamente para iniciar sesión y volver a tomarlo después.

- [ ] **Step 2: Crear un sitio Free sin recarga automática**

Nombre preferido: `lamanitodelvegano`. Verificar en Billing/Usage que el plan sea Free, límite de 300 créditos y auto-recharge desactivado.

- [ ] **Step 3: Configurar variables por nombre y alcance**

Configurar Production y Deploy Previews con los valores existentes para `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GATEWAY_SHARED_SECRET`, `META_APP_SECRET`, `META_GRAPH_VERSION`, `META_SEND_MODE` y `META_WEBHOOK_VERIFY_TOKEN`. Transferir valores sin imprimirlos; si falta alguno, registrar el nombre y detener solo el flujo que dependa de él.

- [ ] **Step 4: Desplegar una vista previa desde el commit exacto**

Run: `npx netlify-cli deploy --build` desde el worktree enlazado.
Expected: URL `https://*.netlify.app`, deploy `ready`, Next.js adapter detectado y sin secretos en logs.

- [ ] **Step 5: Inspeccionar logs de build y runtime**

Expected: cero errores de importación, variables faltantes, tamaño de función o incompatibilidad de runtime. Advertencias no bloqueantes deben quedar registradas.

### Task 5: Verificar catálogo, carrito y checkout en la vista previa

**Files:**
- Test: `test/netlify-preview.smoke.test.ts`
- Modify: `docs/operations/2026-11-30-netlify-emergency-recovery-result.md`

**Interfaces:**
- Consumes: `NETLIFY_PREVIEW_URL` y Supabase saludable.
- Produces: resultado `PREVIEW_READY = true|false` con evidencia por flujo.

- [ ] **Step 1: Escribir smoke test HTTP parametrizado**

Crear `test/netlify-preview.smoke.test.ts` que consuma `BASE_URL` y afirme HTTP 200 para `/`, una ruta real `/productos/<slug>` y `/checkout`, y que `/api/checkout` rechace payload vacío con 400 sin filtrar secretos.

- [ ] **Step 2: Ejecutar smoke test contra la vista previa**

Run: `$env:BASE_URL='<preview>'; node --test test/netlify-preview.smoke.test.ts`
Expected: PASS.

- [ ] **Step 3: Probar visualmente catálogo y carrito en móvil y escritorio**

Comprobar producto real, agregar, cambiar cantidad, eliminar, volver a agregar y navegar catálogo → producto → checkout. Expected: ítems correctos y sin pérdida/duplicación.

- [ ] **Step 4: Probar manipulación de total**

Enviar al checkout IDs/cantidades válidos junto con un total cliente adulterado si el contrato lo acepta; verificar que la respuesta use el cálculo canónico. Si el contrato no acepta total, verificar que el campo se ignore o rechace.

- [ ] **Step 5: Crear un pedido de prueba por WhatsApp**

Usar cliente `PRUEBA TECNICA NETLIFY`, no completar cobro y conservar el registro para auditoría. Expected: pedido creado una vez, stock actualizado según el comportamiento canónico y redirección `wa.me` con identificador/total correcto.

- [ ] **Step 6: Probar inicialización de Mercado Pago y Flow sin pagar**

Crear pedidos de prueba claramente identificados y detenerse antes de autorizar el pago. Expected: URL segura del proveedor o error de configuración explícito; ninguna transacción cobrada.

- [ ] **Step 7: Revisar logs y duplicados**

Expected: ninguna clave expuesta, ningún 5xx no explicado y un solo pedido por cada idempotency key/intento.

- [ ] **Step 8: Marcar la compuerta de dominio**

Escribir `PREVIEW_READY = true` solo si todas las verificaciones críticas pasan; cualquier fallo mantiene DNS intacto.

- [ ] **Step 9: Commit de pruebas y evidencia**

```powershell
git add test/netlify-preview.smoke.test.ts docs/operations/2026-11-30-netlify-emergency-recovery-result.md
git commit -m "test: verify Netlify storefront recovery"
```

### Task 6: Conectar el dominio con reversión segura

**Files:**
- Modify: `docs/operations/2026-11-30-netlify-emergency-recovery-result.md`
- External state: Netlify custom domains and authoritative DNS web records only.

**Interfaces:**
- Consumes: `PREVIEW_READY = true`, valores DNS requeridos por Netlify y snapshot DNS anterior.
- Produces: `https://lamanitodelvegano.cl` y `https://www.lamanitodelvegano.cl` sirviendo el deploy verificado, más valores de reversión.

- [ ] **Step 1: Capturar DNS autoritativo antes de cambios**

Registrar NS, A/AAAA/CNAME web, MX y TXT relevantes con TTL. Resolver el proveedor autoritativo. No modificar nada en este paso.

- [ ] **Step 2: Añadir ambos dominios en Netlify**

Agregar `lamanitodelvegano.cl` y `www.lamanitodelvegano.cl`. Usar exactamente los registros que Netlify recomiende para ese sitio; no hardcodear destinos universales.

- [ ] **Step 3: Cambiar únicamente registros web**

Modificar A/AAAA/CNAME necesarios para raíz y `www`. Preservar MX, SPF, DKIM, DMARC y verificaciones TXT.

- [ ] **Step 4: Esperar propagación y certificado**

Comprobar resolución desde DNS público y certificado TLS válido para ambos nombres. Expected: Netlify verifica los dominios y HTTPS responde sin advertencias.

- [ ] **Step 5: Repetir smoke y prueba visual en dominio público**

Run: `$env:BASE_URL='https://lamanitodelvegano.cl'; node --test test/netlify-preview.smoke.test.ts`
Expected: PASS; revisar catálogo, carrito y opción WhatsApp en navegador.

- [ ] **Step 6: Probar ruta de reversión sin ejecutarla**

Confirmar que los valores DNS anteriores están completos y pueden restaurarse. Si falla HTTPS, catálogo o checkout, restaurar solo los registros web previos y verificar el resultado.

### Task 7: Cerrar la recuperación y vigilar el límite gratuito

**Files:**
- Modify: `docs/operations/2026-11-30-netlify-emergency-recovery-result.md`
- No deletion of Vercel or VPS resources.

**Interfaces:**
- Consumes: dominio público verificado y métricas Netlify/Supabase.
- Produces: informe final con URL, estado, commit, límites, incidencias y pasos para regresar al VPS.

- [ ] **Step 1: Revisar errores después del cambio**

Inspeccionar logs Netlify de build/runtime y logs Supabase posteriores a las pruebas. Expected: cero errores críticos nuevos.

- [ ] **Step 2: Confirmar el límite duro gratuito**

Registrar créditos Netlify consumidos/restantes, auto-recharge desactivado y umbral operativo de alerta. No habilitar pagos.

- [ ] **Step 3: Verificar actividad Supabase**

Confirmar que el proyecto sigue `ACTIVE_HEALTHY` y que las solicitudes reales generan actividad para reducir el riesgo de pausa por inactividad.

- [ ] **Step 4: Completar el informe operativo**

Incluir URLs, SHA desplegado, framework, resultado de catálogo/carrito/WhatsApp/pagos, DNS anterior/nuevo sin secretos, riesgos pendientes y procedimiento de retorno al VPS.

- [ ] **Step 5: Ejecutar verificación final completa**

Run: `npm test`, `npm run build` y smoke contra producción.
Expected: todo PASS.

- [ ] **Step 6: Commit final**

```powershell
git add docs/operations/2026-11-30-netlify-emergency-recovery-result.md
git commit -m "docs: record Netlify emergency recovery"
```

