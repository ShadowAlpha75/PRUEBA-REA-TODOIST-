# Tasks Done

Aplicación web moderna de gestión de tareas, proyectos, calendario, filtros avanzados, productividad/Karma, sincronización en la nube con **Firebase** e integración con **Google Drive**, inspirada en las funcionalidades clave de **Todoist** (ver investigación técnica en [docs/ANALISIS_TODOIST.md](./docs/ANALISIS_TODOIST.md)).

## Características principales

- **Añadir rápido (`Q`) con lenguaje natural ES/EN:** reconoce fechas (`hoy`, `mañana`, `próximo lunes`, `en 3 días`, `28 dic`), horas (`a las 16:00`, `9:30`, `6pm`), duración (`durante 45m`, `1h 30m`), recurrencias (`cada día`, `cada lunes`, `cada mes`, `cada día laboral`), plazos (`{31 dic}`), prioridades (`p1`–`p4`), `#Proyecto`, `/Sección` y `@etiqueta`, con escape interactivo de tokens.
- **Prioridades P1–P4 y colores de fecha:** banderas y checkboxes codificados por urgencia (rojo, naranja, azul, gris) y fechas coloreadas automáticamente (vencida, hoy, mañana, 2–7 días, 8+ días).
- **Proyectos, subproyectos, secciones y plantillas:** jerarquía anidada, favoritos, 18 colores y creación rápida desde plantillas (*Seguimiento de proyecto*, *Planificación semanal*, *Lanzamiento de producto*, *Matriz de Eisenhower*).
- **Vistas flexibles en 1 clic:** **Lista**, **Tablero (Kanban)** y **Calendario** (Día, Semana y Mes), con opciones de ordenación, agrupación y *Mostrar completadas*.
- **Calendario con Time Blocking:** bloque superior *Todo el día*, grilla horaria con bloques proporcionales a la duración, indicador de hora actual, bloques superpuestos lado a lado, panel lateral *Planificar / Sin fecha*, arrastrar para reprogramar y redimensionar duración.
- **Motor de filtros avanzados y etiquetas:** operadores `&`, `|`, `!`, `()`, listas múltiples con `,` (ej. *Matriz de Eisenhower*: `p1, p2, p3, p4`), comodines `*`, criterios de fecha/plazo/prioridad/`#`/`##`/`/`/`@`/`buscar:`/`subtarea` y **Asistente de filtros** en español.
- **Productividad, Karma (8 niveles) y Reportes:** objetivos diarios (5) y semanales (25), rachas respetando días de descanso y modo vacaciones, gráficos SVG (7 días apilados por proyecto, 4 semanas y tendencia Karma), presets de actividad y exportación a **Markdown (`.md`)** y **CSV**.
- **Google Drive API v3 (OAuth 2.0 `drive.file`):** respaldo/restauración JSON en la carpeta `"Tasks Done"`, exportación directa de proyectos a **Google Sheets** seleccionando columnas y adjuntos/enlaces de Drive dentro de cada tarea.
- **Firebase en la nube + Modo Local automático:** funciona al instante en `localStorage` con datos demo realistas y cambia en tiempo real a **Firebase Auth + Cloud Firestore** (con caché offline multi-pestaña y migración 1-clic) al añadir las variables de entorno.
- **Tema Claro y Tema Oscuro** completamente responsivos para escritorio y móvil.

## Ejecución local

```bash
npm install
npm run dev
```

La aplicación estará disponible en `http://localhost:5173`.

## Scripts útiles

| Comando | Descripción |
| :--- | :--- |
| `npm run dev` | Inicia el servidor de desarrollo de Vite |
| `npm run test` | Ejecuta las pruebas unitarias con Vitest (`nlpParser`, `filterEngine`, `karmaEngine`) |
| `npm run typecheck` | Comprueba los tipos de TypeScript (`tsc --noEmit`) |
| `npm run build` | Verifica tipos y genera el bundle de producción en `dist/` |
| `npm run preview` | Sirve localmente el build de producción |

## Configuración de Firebase (Nube)

1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com/).
2. Activa **Authentication** con el proveedor **Google**.
3. Crea una base de datos **Cloud Firestore** (`firebase.json` apunta por defecto a `tasks-done-db`; ajusta `database` o `VITE_FIREBASE_DATABASE_ID` si usas `(default)`) y publica las reglas de seguridad de `firestore.rules`:
   ```bash
   firebase deploy --only firestore:rules
   ```
   (o pega manualmente el contenido de `firestore.rules` en Firebase Console → Firestore → Reglas).
4. Copia `.env.example` a `.env` y completa tus credenciales `VITE_FIREBASE_*` (y opcionalmente `VITE_FIREBASE_DATABASE_ID`).
5. En Firebase Console → Authentication → Settings → **Authorized domains**, añade tu dominio de producción de Vercel (ej. `tu-app.vercel.app`).

## Configuración de Google Drive (OAuth 2.0)

1. En [Google Cloud Console](https://console.cloud.google.com/), habilita **Google Drive API**.
2. Configura la pantalla de consentimiento OAuth y añade el scope no sensible `https://www.googleapis.com/auth/drive.file`.
3. Crea un **ID de cliente OAuth 2.0** (tipo *Aplicación web*) añadiendo tus orígenes autorizados (`http://localhost:5173` y tu URL de Vercel).
4. Pega el valor en `VITE_GOOGLE_DRIVE_CLIENT_ID` dentro de `.env` (o directamente en la pestaña **Google Drive** de la app).

> **Sin credenciales OAuth** puedes seguir usando toda la exportación/importación JSON, la descarga CSV UTF-8 BOM compatible con Google Sheets, la exportación Markdown y los enlaces adjuntos de Google Drive en cada tarea.

## Despliegue en Vercel

1. Importa este repositorio en [Vercel](https://vercel.com/).
2. Framework preset: **Vite** (`Build Command`: `npm run build`, `Output Directory`: `dist`).
3. Añade las variables de entorno de `.env.example` en **Project Settings → Environment Variables**.
4. `vercel.json` ya incluye las reescrituras SPA y las cabeceras de seguridad (`Cross-Origin-Opener-Policy: same-origin-allow-popups`, `X-Frame-Options: DENY`, `Strict-Transport-Security`, `Permissions-Policy` y `Content-Security-Policy`).

## Seguridad operativa en Google Cloud Console

- Restringe la clave pública web (`apiKey` de `firebase-applet-config.json`) en **APIs & Services → Credentials** mediante **HTTP referrers** permitidos (tu dominio de Vercel, GitHub Pages y `localhost` solo en desarrollo) y **API restrictions** limitándola únicamente a **Identity Toolkit API**, **Token Service API** y **Cloud Firestore API**.
- Evalúa activar **Firebase App Check** (reCAPTCHA Enterprise o reCAPTCHA v3) para proteger Firestore frente a tráfico automatizado fuera de la app.
- Recuerda que en el flujo actual de OAuth de Drive se carga el script de Google Identity Services bajo demanda al abrir la vista de Google Drive.

