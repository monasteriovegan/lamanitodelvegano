# Recuperación de emergencia en Netlify — resultado operativo

Fecha de inicio: 2026-11-30 (America/Santiago)
Fecha de publicación y corte DNS: 2026-12-02 (America/Santiago)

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
- La selección errónea del lockfile padre se corrigió fijando `turbopack.root` al repositorio.
- Contrato Netlify TDD: prueba falló primero por ausencia de `netlify.toml`; después pasó 2/2.
- Suite final tras adaptar Netlify y el dominio: PASS; 575 pruebas, 0 fallos.
- Build final de Netlify: PASS. El empaquetador informó una advertencia de resolución de `@opentelemetry/api` en el Edge bundle; el deploy conservó las funciones y las rutas públicas verificadas respondieron 200.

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

- Proyecto Netlify Free: `lamanitodelvegano` (`ae6f0a00-44c4-4627-ae01-bdf07c48d680`).
- URL de respaldo verificada: `https://lamanitodelvegano.netlify.app`.
- Deploy de producción final: `6b0f921e16a69464d6cda30f`.
- Producción pública; Deploy Previews privados.
- Portada, API de catálogo, producto, carrito y checkout respondieron 200. Se agregó una empanada al carrito y el total de `$2.900` llegó al checkout; no se creó un pedido real.
- El catálogo público devolvió 14 productos activos/visibles desde el Supabase canónico.
- `NEXT_PUBLIC_SITE_URL` y `SITE_URL` quedaron configuradas como `https://lamanitodelvegano.cl` y se redesplegó.
- `PREVIEW_READY`: `true`.

## Dominio y DNS

- Vercel rechazó nuevas escrituras DNS porque el equipo superó sus límites de uso y está bloqueado; no se contrató ni cobró un plan.
- Se creó la zona DNS gratuita de Netlify y se copiaron antes del corte los registros `supabase`, SPF/MX de `send`, DKIM de Resend, CAA y el comodín de Vercel.
- NIC Chile aceptó el cambio de delegación a `dns1.p01.nsone.net`, `dns2.p01.nsone.net`, `dns3.p01.nsone.net` y `dns4.p01.nsone.net`.
- Google Public DNS y Cloudflare DNS ya observan los cuatro nameservers de Netlify.
- El dominio principal y `www` resuelven a Netlify. `www` queda como redirección automática al dominio principal.
- HTTPS: certificado Let's Encrypt emitido para `lamanitodelvegano.cl` y `*.lamanitodelvegano.cl`, con vencimiento 2027-03-02; Netlify fuerza HTTPS.
- Verificación final: dominio raíz 200, catálogo 200 con 14 productos, producto 200, checkout 200, POST vacío de checkout 400 y `www` 301 al dominio raíz.
- Durante la propagación, cachés antiguas pueden servir temporalmente la respuesta `DEPLOYMENT_DISABLED` de Vercel. Google, Cloudflare y las dos IP actuales de Netlify ya devolvieron la configuración y el contenido nuevos.
- `DOMAIN_READY`: `true` en Netlify; la propagación de cachés externas puede continuar durante algunas horas.

## Límites operativos conocidos

- El plan Free de Netlify muestra la insignia obligatoria `Powered by Netlify`; ocultarla requiere un plan pagado.
- Los secretos de Mercado Pago y Flow no se pudieron recuperar desde Vercel y no se inventaron. El carrito y la interfaz de checkout funcionan, pero el pago online no se declara operativo hasta reinstalar y probar esas credenciales.
- La coordinación de compra por WhatsApp sigue siendo la ruta comercial de emergencia, además del catálogo público.

