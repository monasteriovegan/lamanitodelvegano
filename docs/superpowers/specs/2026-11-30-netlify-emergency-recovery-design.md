# Recuperación gratuita de La Manito en Netlify

## Intención

Volver a poner `lamanitodelvegano.cl` en línea sin costos iniciales para que el negocio pueda volver a generar ventas antes de contratar nuevamente un VPS. La web debe servir simultáneamente como catálogo virtual y como tienda con el carrito existente.

## Objetivos

- Reanudar el proyecto Supabase existente `adrydqvahzqjbgtcvlay`; no crear otra base de datos ni otro catálogo.
- Publicar en Netlify Free una copia verificable de la aplicación Next.js actual.
- Mantener catálogo, páginas de producto, carrito, zonas, cupones, creación de pedidos, actualización de stock y las opciones Mercado Pago, Flow y WhatsApp.
- Conservar `lamanitodelvegano.cl` y `www.lamanitodelvegano.cl`.
- Permitir que quienes prefieran WhatsApp armen el pedido en la web y continúen la conversación desde el checkout.
- Evitar cargos automáticos: usar solamente planes gratuitos durante esta recuperación.

## No objetivos

- No reemplazar el VPS como infraestructura definitiva.
- No crear un segundo Supabase ni sincronizar dos catálogos mantenidos por separado.
- No desplegar todavía agentes autónomos o procesos permanentes.
- No cambiar el registrador del dominio ni borrar el proyecto Vercel existente.
- No publicar ramas de desarrollo ni los archivos locales sin confirmar del checkout actual.

## Restricciones y seguridad

- Presupuesto inicial: USD 0.
- Supabase continúa siendo la fuente canónica de productos, precios, stock, zonas, cupones, clientes y pedidos.
- Los secretos se configurarán en el proveedor y nunca se mostrarán en logs, documentos o Git.
- El dominio seguirá apuntando a su destino actual hasta que la vista previa de Netlify pase las pruebas.
- Se preservarán los registros DNS ajenos a la web, especialmente MX y TXT de correo/verificación.
- La base de despliegue será el último commit de producción comprobado como READY en Vercel (`09a19e7d0ee2f6df5a58eaeb0ffae103729b2651`). Cambios posteriores solo se incorporarán si una prueba demuestra que son necesarios.
- El checkout local actualmente abierto está en una rama de trabajo con archivos sin confirmar; no se modificará ni publicará directamente.

## Enfoques considerados

### 1. Vercel Hobby nuevo

Técnicamente rápido, pero descartado: Vercel limita Hobby a uso personal y no comercial, por lo que una tienda puede volver a ser suspendida.

### 2. Cloudflare Workers Free

Posible y útil para una arquitectura futura de agentes durables, pero el traslado de Next.js requiere una adaptación más profunda y pruebas específicas de compatibilidad. No es el camino de recuperación más corto.

### 3. Netlify Free con Supabase existente — elegido

Netlify ofrece compatibilidad directa con Next.js moderno, App Router, SSR, Route Handlers y Server Actions. Su plan gratuito tiene límite duro y no genera cobros automáticos. Es el camino con menor cambio para preservar el carrito y checkout actuales.

## Arquitectura aprobada

1. Restaurar el Supabase existente y esperar el estado saludable.
2. Crear un worktree limpio en el commit de producción comprobado.
3. Verificar instalación, pruebas y build sin usar secretos reales en salida.
4. Crear una vista previa en Netlify Free desde el mismo repositorio/aplicación.
5. Configurar en Netlify las variables necesarias, incluyendo URL y claves de Supabase y secretos de pagos/webhooks, sin exponer valores.
6. Probar la vista previa de extremo a extremo.
7. Reasignar el dominio únicamente después de aprobar las pruebas.
8. Verificar DNS, HTTPS, catálogo, carrito y checkout en el dominio público.
9. Mantener Vercel y el VPS sin borrarlos para permitir una reversión rápida.

## Verificación requerida antes del cambio de dominio

- La portada y las páginas de producto cargan datos reales del Supabase restaurado.
- Agregar, modificar y eliminar productos del carrito funciona en móvil y escritorio.
- Navegar al checkout no pierde el carrito.
- Zonas, costos de despacho y cupones se calculan desde datos canónicos.
- El servidor recalcula precios y no confía en totales enviados por el navegador.
- Se puede crear un pedido de prueba claramente identificado sin realizar un cobro real.
- La opción WhatsApp crea el pedido y abre el mensaje correspondiente.
- Mercado Pago y Flow generan su inicio de pago sin completar una transacción real, si las credenciales existentes lo permiten.
- Los callbacks/webhooks responden por HTTPS.
- No aparecen secretos en el cliente, logs o artefactos.
- La vista previa responde correctamente antes de cualquier cambio DNS.

## Cambio de dominio y reversión

- Se inspeccionará primero el proveedor DNS autoritativo y se registrarán los valores actuales.
- Solo se cambiarán los registros web exigidos por Netlify para el dominio raíz y `www`.
- Si la verificación posterior falla, se restaurarán los valores web anteriores; los registros de correo no se tocarán.
- El resultado solo se declarará activo después de comprobar HTTP/HTTPS y el flujo visible del catálogo y carrito.

## Riesgos aceptados

- Netlify Free tiene 300 créditos mensuales y puede pausar el sitio al alcanzar el límite; no producirá cobros automáticos.
- Supabase Free puede volver a pausarse tras baja actividad. El tráfico real suele mantenerlo activo, pero no hay garantía de disponibilidad de pago.
- Las integraciones de pago pueden exigir actualizar URLs de retorno o webhook cuando cambie el origen público.

## Criterio de éxito

`lamanitodelvegano.cl` vuelve a mostrar el catálogo real y permite completar el carrito existente mediante WhatsApp o iniciar los medios de pago configurados, usando el mismo Supabase, sin pagar alojamiento y con una ruta de reversión comprobada.

