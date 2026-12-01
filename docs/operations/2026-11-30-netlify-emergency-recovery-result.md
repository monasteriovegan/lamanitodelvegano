# Recuperación de emergencia en Netlify — resultado operativo

Fecha de inicio: 2026-11-30 (America/Santiago)

## Alcance

- Presupuesto autorizado: USD 0.
- Base canónica reutilizada: Supabase `adrydqvahzqjbgtcvlay`.
- Commit base: `09a19e7d0ee2f6df5a58eaeb0ffae103729b2651`.
- Rama aislada: `codex/netlify-emergency-recovery`.
- Checkout original preservado sin modificaciones.

## Línea base

- Node.js: `v24.16.0`.
- npm: `11.13.0`.
- Next.js: `16.2.9`.
- React: `19.2.4`.
- `npm ci`: PASS; 368 paquetes instalados desde lockfile.
- `npm test`: PASS; 570 pruebas, 0 fallos.
- `npm run build`: PASS al proporcionar la URL/clave pública canónicas y un placeholder local de servicio usado únicamente para comprobar el empaquetado. La clave real no se escribió en el checkout.
- Primer intento de build sin variables: fallo esperado durante prerender de `/admin/callback` con `Supabase server configuration is incomplete`.
- `npm audit`: 18 avisos (9 moderados, 8 altos y 1 crítico). No se ejecutó `npm audit fix --force` para evitar cambios incompatibles durante la recuperación.
- Advertencia no bloqueante: Next.js detecta un lockfile padre y otro en el repositorio.
- Contrato Netlify TDD: prueba falló primero por ausencia de `netlify.toml`; después pasó 2/2.
- Suite tras añadir Netlify: PASS; 572 pruebas, 0 fallos.
- Build tras añadir Netlify: PASS.

## Variables requeridas (solo nombres)

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SITE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `META_APP_SECRET`
- `META_WEBHOOK_VERIFY_TOKEN`
- `META_GRAPH_VERSION`
- `META_SEND_MODE`
- `META_CONVERSIONS_API_ACCESS_TOKEN`
- `META_TEST_EVENT_CODE`
- `GATEWAY_SHARED_SECRET`
- `LMV_CRON_RECONCILE_ENABLED`
- `LMV_CRON_OPPORTUNITIES_ENABLED`
- `LMV_CRON_ABANDONED_CARTS_ENABLED`
- `LMV_CUTOVER_FREEZE`

## Supabase

- Restauración: aceptada.
- Estado verificado: `ACTIVE_HEALTHY`.
- URL pública: `https://adrydqvahzqjbgtcvlay.supabase.co`.
- Conteos no sensibles: 15 productos, 8 zonas, 0 cupones y 67 pedidos.
- Tablas críticas presentes y con RLS: `productos`, `zonas`, `cupones`, `pedidos`, `carts`, `cart_items`, `cart_attribution`.
- `checkout_schema_ready_v2()`: `true`.
- Políticas encontradas sobre las tablas críticas: 25.
- El guard existente de esquema incompatible se verificó en `test/repositories.test.ts`: bloquea antes de calcular/escribir y devuelve `SCHEMA_MIGRATION_REQUIRED`.
- Health Advisor: sin alertas.
- Riesgo detectado: `public._catalog_asset_staging_20260910` tiene RLS desactivado. No se corrigió automáticamente porque habilitar RLS sin políticas puede bloquear usos legítimos.
- Avisos de seguridad adicionales: funciones con `search_path` mutable, funciones `SECURITY DEFINER` ejecutables por roles públicos y protección de contraseñas filtradas desactivada. Se registran para una revisión posterior; no se alteró el esquema durante la recuperación.
- Avisos de rendimiento: índices/foreign keys y políticas permisivas redundantes. No bloquean el despliegue de emergencia.

## Despliegue

- Vista previa Netlify: pendiente.
- `PREVIEW_READY`: `false`.
- Cambio DNS: no ejecutado.

