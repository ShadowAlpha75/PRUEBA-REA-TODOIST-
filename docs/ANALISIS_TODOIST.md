# Análisis Funcional de Todoist y Especificación de Tasks Done

## 1. Metodología y nota sobre REA (*Reverse Engineer Anything*)

El presente informe documenta las funcionalidades centrales de **Todoist** extraídas mediante una metodología **clean-room** (recreación limpia basada en especificaciones públicas y documentación oficial) para diseñar **Tasks Done**.

- **Estado de REA (`morluto/rea` / `rea-agents`):** el servidor MCP de REA no estaba instalado en este entorno remoto y, además, la aplicación autenticada `app.todoist.com` es un servicio propietario tras inicio de sesión. De acuerdo con el propio *disclaimer* de REA, su uso está destinado a software propio o autorizado y se recomienda separar las observaciones funcionales del código de reimplementación.
- **Fuentes públicas oficiales consultadas (diciembre de 2026):**
  - Sitio principal en español: `https://www.todoist.com/es`
  - Catálogo de características: `https://www.todoist.com/es/features`
  - Centro de Ayuda oficial de Todoist: creación de tareas y fechas en lenguaje natural, prioridades `p1`–`p4`, proyectos/secciones/subproyectos, vistas Lista/Tablero/Calendario, sintaxis completa de filtros y etiquetas, productividad/Karma, reportes de actividad e integración de exportación a Google Sheets / Google Drive.

---

## 2. Los 7 Pilares Funcionales de Todoist

### 2.1 Creación de tareas (*Añadir rápido* / Quick Add) y lenguaje natural

Todoist destaca por capturar tareas con mínima fricción mediante un cuadro modal accesible con el atajo global `Q`:

- **Reconocimiento de fechas en lenguaje natural:** expresiones únicas (`hoy`, `mañana`, `viernes`, `próxima semana`, `este fin de semana`, `fin de mes`, `en 5 días`, `27/1`, `2026-12-31`), horas (`16:00`, `9am`, `por la mañana` = 09:00, `por la tarde` = 16:00, `por la noche` = 20:00) y escape manual haciendo clic sobre un token resaltado si forma parte del título (ej. `"Crear reporte mensual"`).
- **Fechas recurrentes:** `cada día`, `cada semana`, `cada lunes`, `cada 3 días`, `cada mes`, `cada día laboral`, `cada fin de semana`. Al completar una tarea recurrente, no se archiva definitivamente sino que avanza automáticamente a su siguiente fecha válida.
- **Plazos (*deadlines*):** fecha límite independiente de la fecha programada de trabajo, indicada con llaves `{28 feb}` o `{2026-12-31}`.
- **Duración (*time blocking*):** tiempo estimado asignado a la tarea para representarla proporcionalmente en la vista de calendario (ej. `durante 45m`, `durante 1h 30m` o `[45m]`).
- **Atajos en línea:**
  - `p1`–`p4`: prioridad.
  - `#Proyecto` (con `\` para espacios): asignación de proyecto.
  - `/Sección`: asignación de sección dentro del proyecto.
  - `@etiqueta`: una o varias etiquetas.
- **Jerarquía y contexto:** subtareas anidadas, descripciones ricas, comentarios con marca temporal, recordatorios y adjuntos/enlaces.
- **Código de color fijo para fechas:**

| Estado / Cercanía | Color en Todoist | Referencia Hex |
| :--- | :--- | :--- |
| Vencida | Rojo | `#D1453B` |
| Hoy (en plazo) | Verde | `#058527` |
| Mañana | Marrón / Ámbar | `#AD6200` |
| Próximos 2 a 7 días | Morado | `#692FC2` |
| 8 días o más | Gris neutro | Secundario |

---

### 2.2 Prioridades (P1–P4) y Matriz de Eisenhower

Todoist implementa cuatro niveles visuales reflejados tanto en el icono de bandera como en el anillo del checkbox:

| Nivel | Color | Significado | Uso sugerido (Eisenhower) |
| :--- | :--- | :--- | :--- |
| **P1** | Rojo (`#D1453B`) | Urgente e importante | Hacer de inmediato |
| **P2** | Naranja (`#EB8909`) | Importante | Programar fecha |
| **P3** | Azul (`#246FE0`) | Media / Delegable | Delegar o agrupar |
| **P4** | Gris (`#808080`) | Normal (por defecto) | Hacer al final o descartar |

Los usuarios pueden asignar prioridad escribiendo `p1`–`p4` en *Añadir rápido*, desde el selector de metadatos, desde el menú rápido o al ordenar la vista por prioridad. En vistas *Hoy* y *Próximo*, las tareas de mayor prioridad suben automáticamente.

---

### 2.3 Proyectos, subproyectos, secciones y vistas flexibles

- **Buzón (*Inbox*):** proyecto especial de captura sin fricción para tareas aún no clasificadas.
- **Proyectos y subproyectos:** cada proyecto tiene nombre, color (paleta curada), icono, estado *Favorito*, vista predeterminada y posible proyecto padre (`parentId`) para jerarquía anidada.
- **Secciones:** divisiones lógicas dentro de un proyecto (ej. *Por hacer*, *En progreso*, *Revisión*). Colapsables en modo Lista y columnas en modo Tablero.
- **Vistas flexibles sobre los mismos datos:**
  - **Lista:** lectura vertical rápida, bloque superior de *Vencidas* con botón *Reprogramar*, reordenación y drag & drop entre secciones.
  - **Tablero (Kanban):** columnas horizontales por sección (o por prioridad/fecha), arrastrar y soltar tarjetas entre columnas y creación rápida inline.
  - **Calendario:** planificación temporal visual en 1 día, 7 días o mes completo.
- **Opciones de ordenación y agrupación:**
  - Ordenación: Manual, Nombre, Fecha, Fecha límite, Prioridad, Fecha de adición.
  - Agrupación: Predeterminado/Sección, Fecha, Prioridad, Proyecto, Etiqueta.
  - Interruptor *Mostrar tareas completadas*.

---

### 2.4 Calendario y planificación temporal (*Time Blocking*)

- **Vistas Día (1 día), Semana (7 días) y Mes.**
- **Banda superior *Todo el día*:** agrupa tareas con fecha asignada pero sin hora específica (y tareas completadas si se activa la opción).
- **Grilla horaria:** bloques posicionados por `dueTime` con altura proporcional a `durationMinutes`, línea roja de hora actual y layout lado a lado cuando existen bloques superpuestos.
- **Panel lateral *Planificar / Sin fecha*:** muestra tareas vencidas, sin programar o sin fecha para arrastrarlas directamente hacia un hueco horario o día del calendario.
- **Interacción directa:** arrastrar para reprogramar día/hora, arrastrar el borde inferior para redimensionar la duración, soltar en *Sin fecha* para limpiar la fecha y hacer clic en cualquier hueco horario para crear una tarea con esa fecha y hora.

---

### 2.5 Filtros avanzados y etiquetas

Los filtros son búsquedas guardadas con un lenguaje de consultas booleano:

| Operador / Sintaxis | Significado | Ejemplo |
| :--- | :--- | :--- |
| `&` | Y lógico (AND) | `hoy & p1` |
| `\|` | O lógico (OR) | `hoy \| vencidas` |
| `!` | Negación (NOT) | `!subtarea` |
| `( )` | Agrupación por precedencia | `(hoy \| vencidas) & #Trabajo` |
| `,` | Múltiples listas separadas en una vista | `p1, p2, p3, p4` |
| `*` | Comodín | `@urg*`, `#*Trabajo` |
| `#Proyecto` / `##Proyecto` | Proyecto exacto / con subproyectos | `##Trabajo & !#Archivo` |
| `/Sección` | Sección | `#Trabajo & /Revisión` |
| `@etiqueta` / `sin etiquetas` | Etiquetas | `hoy & @correo` |
| `p1`..`p4` / `sin prioridad` | Prioridad | `(p1 \| p2) & 7 días` |
| `fecha:`, `fecha antes de:`, `fecha después de:` | Fecha programada | `fecha antes de: +3 días` |
| `plazo:`, `sin plazo` | Plazos (*deadlines*) | `!sin plazo` |
| `hoy`, `mañana`, `ayer`, `vencidas`, `od`, `sin fecha`, `sin hora`, `recurrente`, `N días` | Palabras clave temporales | `vencidas & !sin hora` |
| `subtarea` | Subtareas | `!subtarea` |
| `buscar:` / `search:` | Búsqueda de texto | `buscar: reunión & hoy` |
| `creado:` | Fecha de creación | `creado: hoy` |
| `ver todo` / `todas` | Todas las tareas activas | `ver todo & !#Buzón` |

Además, Todoist ofrece **Filter Assist** (describir la consulta en lenguaje natural para generar el filtro automáticamente) y etiquetas transversales a todos los proyectos.

---

### 2.6 Integración con Google Drive y Exportación a Google Sheets

En el ecosistema oficial de Todoist, Google Drive se complementa mediante:

1. **Adjuntar / vincular archivos de Google Drive** (Docs, Sheets, Slides, PDFs, carpetas) dentro de tareas y comentarios para conservar contexto sin convertir el gestor en un sistema de almacenamiento masivo.
2. **Extensión *Export to Google Sheets*:** permite elegir un proyecto y seleccionar exactamente qué campos exportar (título, descripción, sección, prioridad, fecha, plazo, fecha de creación, etiquetas, estado) para generar una hoja de cálculo directamente en Google Drive.
3. **Automatizaciones / Respaldos:** sincronización o respaldo de proyectos y listas en Drive (en *Tasks Done* se implementa directamente con OAuth 2.0 `drive.file` + Drive REST API v3 sin depender de Zapier ni IFTTT).

---

### 2.7 Productividad, Karma y Reportes de Actividad

#### Vista de Productividad
- Total histórico de tareas completadas y fecha de inicio.
- **Meta diaria** (por defecto `5`) y **meta semanal** (por defecto `25`), configurables (valor `0` desactiva el objetivo).
- **Rachas** actuales y récord histórico diario/semanal.
- **Resumen últimos 7 días:** gráfico de barras apiladas coloreadas según el color de cada proyecto con línea de meta diaria.
- **Resumen últimas 4 semanas:** progreso semanal apilado por proyecto.
- **Días de descanso** (ej. sábados y domingos) y **Modo vacaciones** para proteger rachas.

#### Sistema Karma (8 niveles oficiales)

| Rango de puntos | Nivel en Todoist | Nivel en Tasks Done |
| :--- | :--- | :--- |
| 0 – 499 | Beginner | Principiante |
| 500 – 2 499 | Novice | Novato |
| 2 500 – 4 999 | Intermediate | Intermedio |
| 5 000 – 7 499 | Professional | Profesional |
| 7 500 – 9 999 | Expert | Experto |
| 10 000 – 19 999 | Master | Maestro |
| 20 000 – 49 999 | Grand Master | Gran Maestro |
| 50 000+ | Enlightened | Iluminado |

- **Ganar puntos:** añadir tareas, completarlas a tiempo, usar características avanzadas (etiquetas, recurrencia, recordatorios, plazos), alcanzar metas diarias/semanales y mantener rachas.
- **Perder puntos:** mantener tareas con 5 o más días de retraso.
- **Tendencia Karma:** gráfico lineal de los últimos 7 días.

#### Reportes de Actividad (*Reporting*)
- Registro cronológico de solo lectura de eventos: tareas añadidas, editadas, completadas, descompletadas, eliminadas y comentarios añadidos/eliminados.
- Excluye cambios de etiquetas o archivado/eliminación de proyectos.
- **Presets integrados:** *Toda la actividad*, *Mis tareas completadas*, *Mis favoritos*, *Añadidas recientemente*, *Completadas recientemente*.
- **Filtros:** por proyecto, tipo de evento y rango de fechas.
- **Exportación:** descarga en formato **Markdown (`.md`)** (y en *Tasks Done*, también CSV y copia a Google Drive).

---

## 3. Matriz de Trazabilidad: Todoist → Tasks Done

| Capacidad de Todoist | Implementación en Tasks Done | Archivo(s) principal(es) |
| :--- | :--- | :--- |
| Añadir rápido + NLP (fechas, horas, duración, recurrencia, `{plazo}`, `#`, `/`, `@`, `p1`–`p4`) | Parser bilingüe ES/EN con chips interactivos y clic para escapar falsos positivos | `src/lib/nlpParser.ts`, `src/components/QuickAddModal.tsx` |
| Prioridades P1–P4 y colores de fecha | Banderas, anillos de checkbox animados y badges con paleta oficial | `src/lib/dateUtils.ts`, `src/components/TaskRow.tsx` |
| Proyectos, subproyectos, secciones y plantillas | Árbol jerárquico, 18 colores, favoritos y galería de plantillas | `src/components/Sidebar.tsx`, `src/components/ProjectModal.tsx` |
| Vistas Lista, Tablero Kanban y Calendario | Cambio instantáneo por vista con ordenación, agrupación y drag & drop | `ListView.tsx`, `BoardView.tsx`, `CalendarView.tsx`, `ViewDisplayMenu.tsx` |
| Time Blocking y panel *Sin fecha* | Grilla horaria 00:00–23:00, redimensionado de duración y bloques en paralelo | `src/components/CalendarView.tsx` |
| Motor de filtros + Filter Assist | Lexer/AST booleano (`&`, `\|`, `!`, `()`, `,`, `*`) + asistente en español | `src/lib/filterEngine.ts`, `src/components/FiltersLabelsView.tsx`, `FilterModal.tsx` |
| Google Drive y Exportación a Google Sheets | OAuth 2.0 `drive.file`, respaldo JSON bidireccional, export Sheets/CSV con selector de campos y adjuntos en tareas | `src/services/googleDrive.ts`, `src/components/DriveSyncView.tsx` |
| Productividad, Karma y Reportes | Metas/rachas/vacaciones, 8 niveles, gráficos SVG 7d/4s/Karma, presets y export Markdown | `src/lib/karmaEngine.ts`, `src/components/ReportsProductivityView.tsx` |
| Sincronización en la nube | Firebase Auth (Google Sign-In) + Firestore en tiempo real con caché offline + modo local automático y migración en 1 clic | `src/services/firebase.ts`, `src/services/dataRepository.ts`, `src/components/CloudAuthModal.tsx` |
