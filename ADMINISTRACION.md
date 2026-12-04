# Administración de contactos y estimador

## Qué incluye

- `/admin`: acceso privado con control para mostrar/ocultar la contraseña y sidebar. Contacto tiene vistas independientes para teléfonos y correos; Estimador tiene tarifas, horas/factores y márgenes.
- Los teléfonos de ventas, soporte y atención al cliente 1 son también sus destinatarios de WhatsApp. Los formularios de cotización y el estimador usan la línea de ventas.
- Las líneas de sede son independientes. Inicialmente conservan la línea nacional; confirme los números definitivos con el cliente.
- Correos editables: comercial, selección/hojas de vida, protección de datos y solicitudes del estimador. Se actualizan el texto, los enlaces `mailto:` y los destinatarios de los formularios de empleo y del estimador.
- Permite editar los valores numéricos del estimador, no sus fórmulas ni código. No se inventaron tarifas 2027: los valores iniciales siguen siendo los del 10 de noviembre de 2026.
- No permite modificar cifras empresariales ni otros contenidos.
- Los registros anteriores con solo teléfonos se leen sin sobrescribirlos y muestran los correos de respaldo hasta su siguiente guardado. Los clientes anteriores que guardan solo teléfonos conservan los correos ya editados.

## Activación en Vercel (una sola vez)

1. En el proyecto de Vercel conectado a GitHub, cree/conecte una base **Upstash Redis** desde Marketplace. Compruebe su precio/plan antes de contratarla. No se crea ningún servicio de pago automáticamente.
2. En **Settings → Environment Variables**, configure las credenciales REST de esa base:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN` (token con permisos de escritura, no el token de solo lectura).
   - Si la integración de Vercel genera `KV_REST_API_URL` y `KV_REST_API_TOKEN`, puede conservar esos nombres: también son compatibles. Basta un par completo; no necesita duplicarlos. No se usan `KV_REST_API_READ_ONLY_TOKEN`, `KV_URL` ni `REDIS_URL`.
3. En su terminal local ejecute `node scripts/create-admin-credentials.mjs`. Introduzca una contraseña larga dos veces; no se muestra ni se guarda en archivos. Guárdela en un gestor de contraseñas.
4. Copie los valores generados a las variables privadas de Vercel:
   - `CONTACT_ADMIN_PASSWORD_HASH` (contraseña derivada con scrypt y sal aleatoria).
   - `CONTACT_SESSION_SECRET` (firma de la sesión).
5. Opcional: defina `CONTACT_ADMIN_ORIGIN=https://colcranes.com` para limitar la edición a ese dominio exacto. En ese caso inicie sesión desde ese dominio, no desde `www` ni una URL de preview.
6. Despliegue el código y las variables. Mantenga el preset **Astro**, el comando de build y el directorio `dist` actuales. Vercel publica las funciones Node de `api/` por separado; no hace falta convertir la web a SSR ni instalar un CMS.
7. Abra `https://colcranes.com/admin`, inicie sesión, cambie un teléfono y guarde. Verifique el texto, `tel:` y WhatsApp en una ventana privada y en móvil.

Después de esta activación, **guardar contactos o publicar tarifas no requiere commits ni nuevos despliegues**. En un despliegue normal las ediciones permanecen en Redis. El estimador usa las mismas variables y sesión del panel; no necesita credenciales adicionales.

No comparta la base de producción con previews públicos de ramas no confiables. Use una base y credenciales separadas para Preview/Development. Las variables nuevas o cambios de contraseña requieren un nuevo despliegue para aplicarse.

## Uso cotidiano

1. Abra `/admin` e introduzca la contraseña.
2. Edite teléfonos con `+` y código de país (ejemplo: `+57 315 629 3396`). No introduzca extensiones ni texto.
3. Edite los correos si lo necesita (una dirección por campo, sin listas ni parámetros).
4. Pulse **Guardar teléfonos** o **Guardar correos**, según la vista, y espere la confirmación. Si falla, el panel mantiene los cambios escritos para poder reintentarlo.
5. Abra o vuelva a enfocar la página pública para ver los nuevos datos. Cierre sesión al terminar.

Cada vista guarda únicamente su grupo de contactos. Puede cambiar de vista sin perder los cambios pendientes. Si varias personas editan los contactos a la vez, prevalece el último guardado; coordine las ediciones.

## Tarifas del estimador

1. Seleccione **Estimador → Tarifas**, **Horas y factores** o **Márgenes**.
2. Edite importes COP, horas, multiplicadores, días de viaje o márgenes. En el panel los márgenes son porcentajes: `10` significa 10 %. Un factor `1,35` significa multiplicar por 1,35, no 135 % de recargo.
   Los importes COP se escriben como texto con `$`, puntos de miles y teclado numérico, sin flechas ni notación exponencial. Al escribir `1250000` se muestra `$ 1.250.000`. También puede pegar `$ 1.250.000 COP`; los valores se envían al servidor como pesos enteros, no como cadenas formateadas. No se admiten centavos distintos de cero, signos negativos ni expresiones como `1e6`.
3. La simulación compara el borrador con los valores publicados, usando el mismo cálculo de `/estimador`. Puede cambiar servicio, equipo, capacidad, cantidad, ubicación y apoyos. En móvil se puede plegar la simulación.
4. Cambiar un campo o de pestaña no modifica la web. Pulse **Publicar cambios** y confirme para publicar todos los valores del estimador juntos.
5. **Descartar cambios** recupera el último estado cargado. **Recargar publicados** consulta de nuevo la versión del servidor y permite resolver conflictos con otro administrador.
6. **Restaurar versión anterior** publica de nuevo la configuración previa. Se conserva una versión anterior, no un historial ilimitado.

Las tarifas iniciales y los 46 campos editables están en `src/data/estimator-config.mjs`. La lógica fija está en `src/utils/estimator.ts`: jornadas de 8 horas con redondeo por media jornada, alquileres por día completo, rango redondeado a $10.000 y referencia de 3 visitas anuales. Los indicadores de movilidad y pernoctación por zona y la naturaleza de cada servicio no se editan en esta fase.

Alturas y andamios con valor cero siguen **pendientes de cotización**, no se interpretan como servicios gratuitos. Al asignarles precio se incluyen en el cálculo y desaparece ese aviso. No se aceptan números negativos, no finitos, campos adicionales ni valores fuera de los límites del formulario.

`/api/estimator` expone la configuración vigente sin caché; publicar y restaurar requiere sesión y origen válido. La clave independiente `colcranes:estimator:v1` conserva configuración, revisión y versión anterior. Redis realiza una comparación atómica de revisión antes de escribir: una sesión con datos antiguos recibe un conflicto y no puede sobrescribir la nueva publicación.

El estimador público consulta las tarifas al abrir o enfocar la página. Si la carga inicial falla, bloquea el cálculo y permite reintentar, en lugar de mostrar precios antiguos como vigentes. Si falla una actualización posterior, conserva la última versión cargada y muestra el aviso. Sin JavaScript no se calcula un precio.

## Seguridad

- Ningún secreto se envía al navegador. Los teléfonos sí son públicos por diseño.
- Las escrituras se validan en el servidor, requieren sesión firmada y origen correcto.
- Cookie `HttpOnly`, `SameSite=Strict`, `Secure` en Vercel; duración máxima de 6 horas.
- Inicio de sesión limitado mediante contadores atómicos en Redis: 10 intentos por IP y 100 globales por 15 minutos. Configure además el firewall de Vercel si necesita protección adicional.
- Para cambiar la contraseña, regenere ambos valores y vuelva a desplegar. Eso invalida las sesiones anteriores.
- `/admin` incluye `noindex, nofollow`; no está enlazado en la navegación ni en el sitemap. La protección real está en la API, no en ocultar la URL.

## Comportamiento del sitio estático

La web consulta `/api/phones` al abrir y volver a enfocar una página, sin caché HTTP. Los textos, enlaces de llamada, WhatsApp y formularios se actualizan en el navegador; el estimador conserva el mensaje preparado al cambiar el destinatario.

Si JavaScript está desactivado, la API no responde o faltan credenciales de Redis, el HTML conserva los teléfonos de respaldo de `src/data/phones.mjs` (o el último estado ya cargado en esa pestaña). El HTML estático y los buscadores que no ejecutan JavaScript no reciben automáticamente las ediciones. Para cambiar también ese respaldo debe actualizar el archivo y desplegar, o migrar el directorio a renderizado en servidor en otra fase.

Si Redis está configurado pero falla, la API devuelve un error; el panel nunca confirma un guardado fallido. Si faltan credenciales de acceso o almacenamiento, el panel permanece cerrado y muestra que requiere configuración.

## Desarrollo y pruebas

Copie `.env.example` a `.env`, complete variables **de desarrollo** y ejecute:

```sh
npm run dev -- --background
npm run check
npm run check:contacts
npm run check:contacts:browser
npm run check:estimator
npm run build
```

El plugin de desarrollo en `scripts/dev-contact-api.mjs` usa los mismos handlers que las funciones de Vercel. `astro preview` sirve solo los archivos estáticos; para probar la API use `astro dev` o un despliegue Preview con su propia base.

La prueba de navegador usa respuestas simuladas de la API y guarda capturas en `.astro/contact-audit/`. Comprueba sidebar, contactos independientes, borradores, publicación, restauración, conflictos, cálculo público y fallos de carga; no modifica contactos ni tarifas reales. Las pruebas de servidor comprueban autenticación, validación y publicación atómica con Redis simulado; la conexión real a Upstash se verifica al activar el despliegue. `check:estimator` mantiene la comparación de 288 combinaciones con la referencia original y prueba cambios de valores sin alterar fórmulas.

Para gestionar el servidor use `astro dev status`, `astro dev logs` y `astro dev stop` (o `npm run dev -- status`, etc.).
