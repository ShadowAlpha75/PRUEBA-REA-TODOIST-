import type {
  ActivityEvent,
  DriveFileKind,
  Task,
  WorkspaceData,
} from '../types/models';
import { toLocalDateFromIso } from '../lib/dateUtils';

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FOLDER_NAME = 'Tasks Done';
const BACKUP_FILE_NAME = 'tasks-done-backup.json';

export interface DriveFileEntry {
  id: string;
  name: string;
  mimeType: string;
  webViewLink?: string;
  modifiedTime?: string;
}

export const DRIVE_KIND_LABELS_ES: Record<DriveFileKind, string> = {
  doc: 'Documento',
  sheet: 'Hoja de cálculo',
  slide: 'Presentación',
  form: 'Formulario',
  pdf: 'PDF',
  folder: 'Carpeta',
  file: 'Archivo',
};

export interface SheetExportField {
  key:
    | 'title'
    | 'description'
    | 'project'
    | 'section'
    | 'priority'
    | 'dueDate'
    | 'dueTime'
    | 'duration'
    | 'deadline'
    | 'recurrence'
    | 'labels'
    | 'status'
    | 'createdAt'
    | 'completedAt';
  label: string;
}

export const SHEET_EXPORT_FIELDS: SheetExportField[] = [
  { key: 'title', label: 'Título' },
  { key: 'description', label: 'Descripción' },
  { key: 'project', label: 'Proyecto' },
  { key: 'section', label: 'Sección' },
  { key: 'priority', label: 'Prioridad' },
  { key: 'dueDate', label: 'Fecha' },
  { key: 'dueTime', label: 'Hora' },
  { key: 'duration', label: 'Duración (min)' },
  { key: 'deadline', label: 'Plazo límite' },
  { key: 'recurrence', label: 'Recurrencia' },
  { key: 'labels', label: 'Etiquetas' },
  { key: 'status', label: 'Estado' },
  { key: 'createdAt', label: 'Creada' },
  { key: 'completedAt', label: 'Completada' },
];

/**
 * Permite únicamente URLs http/https válidas para evitar XSS vía esquemas javascript:/data:.
 */
export function sanitizeExternalUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export class DriveApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

export interface DriveAccessTokenResult {
  accessToken: string;
  expiresAt: number;
}

const DRIVE_ID_RE = /^[a-zA-Z0-9_-]+$/;
const GSI_SRC = 'https://accounts.google.com/gsi/client';
let gsiLoadPromise: Promise<void> | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setDriveUnauthorizedHandler(fn: (() => void) | null): void {
  onUnauthorizedCallback = fn;
}

function validateDriveId(id: string): string {
  const clean = id.trim();
  if (!DRIVE_ID_RE.test(clean)) {
    throw new Error('Identificador de archivo de Google Drive inválido.');
  }
  return encodeURIComponent(clean);
}

function createMultipartBoundary(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tasksDone-${crypto.randomUUID()}`;
  }
  return `tasksDone-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return Promise.resolve();
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gsiLoadPromise) return gsiLoadPromise;

  gsiLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SRC}"]`);
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          gsiLoadPromise = null;
          reject(new Error('No se pudo cargar el servicio de conexión de Google.'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = GSI_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gsiLoadPromise = null;
      script.remove();
      reject(new Error('No se pudo cargar el servicio de conexión de Google.'));
    };
    document.head.appendChild(script);
  });

  return gsiLoadPromise;
}

export function revokeDriveAccessToken(token: string | null): void {
  if (!token || typeof window === 'undefined') return;
  try {
    window.google?.accounts?.oauth2?.revoke?.(token, () => {});
  } catch {
    // Silenciar si GSI no está inicializado
  }
}

export function getEffectiveDriveClientId(overrideId?: string): string {
  const envClientId = import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID?.trim();
  if (envClientId) return envClientId;
  return (overrideId ?? '').trim();
}

export async function requestDriveAccessToken(clientId: string): Promise<DriveAccessTokenResult> {
  if (!clientId) {
    throw new Error(
      'Añade la clave de conexión de Google en la sección de configuración avanzada para vincular tu Drive.'
    );
  }
  await loadGoogleIdentityScript();
  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(
        new Error('El servicio de acceso de Google aún no está listo. Inténtalo en unos segundos.')
      );
      return;
    }
    const tokenClient = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description || resp.error || 'No se pudo conectar con Google Drive.'
            )
          );
          return;
        }
        const expiresInSec = Number(resp.expires_in ?? 3600);
        const safeSec = Number.isFinite(expiresInSec) && expiresInSec > 0 ? expiresInSec : 3600;
        resolve({
          accessToken: resp.access_token,
          expiresAt: Date.now() + safeSec * 1000,
        });
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'Acceso a Google Drive cancelado o bloqueado.'));
      },
    });
    tokenClient.requestAccessToken({ prompt: '' });
  });
}

function mapDriveHttpError(status: number): string {
  if (status === 401) return 'Tu sesión de Google Drive ha caducado. Vuelve a conectar.';
  if (status === 403) return 'Sin permisos suficientes para acceder a este archivo en Google Drive.';
  if (status === 404) return 'No se encontró el archivo o carpeta en Google Drive.';
  if (status === 429) {
    return 'Demasiadas solicitudes a Google Drive. Espera unos segundos e inténtalo de nuevo.';
  }
  if (status >= 500) {
    return 'Google Drive no está disponible temporalmente. Inténtalo más tarde.';
  }
  return 'Error al comunicarse con Google Drive.';
}

async function driveFetch(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    if (import.meta.env.DEV) {
      const text = await res.text().catch(() => '');
      console.error(`Drive HTTP ${res.status}:`, text.slice(0, 300));
    }
    if (res.status === 401 && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    throw new DriveApiError(res.status, mapDriveHttpError(res.status));
  }
  return res;
}

export async function ensureTasksDoneFolder(token: string): Promise<string> {
  const q = encodeURIComponent(
    `name = '${FOLDER_NAME}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`
  );
  const searchJson = (await searchRes.json()) as { files?: { id: string }[] };
  if (searchJson.files && searchJson.files.length > 0) {
    return searchJson.files[0].id;
  }

  const createRes = await driveFetch(token, 'https://www.googleapis.com/drive/v3/files', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function uploadBackupToDrive(
  token: string,
  data: WorkspaceData
): Promise<{ folderId: string; fileId: string; syncedAt: string }> {
  const folderId = await ensureTasksDoneFolder(token);
  const safeFolderId = validateDriveId(folderId);
  const q = encodeURIComponent(
    `name = '${BACKUP_FILE_NAME}' and '${decodeURIComponent(safeFolderId)}' in parents and trashed = false`
  );
  const searchRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`
  );
  const existing = (await searchRes.json()) as { files?: { id: string }[] };
  const payload = JSON.stringify(
    {
      ...data,
      settings: {
        ...data.settings,
        googleDrive: {
          ...data.settings.googleDrive,
          clientId: undefined,
        },
      },
    },
    null,
    2
  );

  let fileId: string;
  if (existing.files && existing.files.length > 0) {
    fileId = existing.files[0].id;
    const safeFileId = validateDriveId(fileId);
    await driveFetch(
      token,
      `https://www.googleapis.com/upload/drive/v3/files/${safeFileId}?uploadType=media`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      }
    );
  } else {
    const metadata = {
      name: BACKUP_FILE_NAME,
      parents: [folderId],
      mimeType: 'application/json',
    };
    const boundary = createMultipartBoundary();
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: application/json\r\n\r\n${payload}\r\n--${boundary}--`;
    const res = await driveFetch(
      token,
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
      {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      }
    );
    const created = (await res.json()) as { id: string };
    fileId = created.id;
  }

  return { folderId, fileId, syncedAt: new Date().toISOString() };
}

export async function restoreBackupFromDrive(token: string): Promise<WorkspaceData> {
  const folderId = await ensureTasksDoneFolder(token);
  const safeFolderId = validateDriveId(folderId);
  const q = encodeURIComponent(
    `name = '${BACKUP_FILE_NAME}' and '${decodeURIComponent(safeFolderId)}' in parents and trashed = false`
  );
  const searchRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)`
  );
  const json = (await searchRes.json()) as { files?: { id: string }[] };
  if (!json.files || json.files.length === 0) {
    throw new Error('No se encontró ninguna copia previa en tu carpeta "Tasks Done" de Google Drive.');
  }
  const safeFileId = validateDriveId(json.files[0].id);
  const fileRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files/${safeFileId}?alt=media`
  );
  return (await fileRes.json()) as WorkspaceData;
}

export async function exportToGoogleSheetsInDrive(
  token: string,
  title: string,
  csvContent: string
): Promise<DriveFileEntry> {
  const folderId = await ensureTasksDoneFolder(token);
  const metadata = {
    name: title,
    parents: [folderId],
    mimeType: 'application/vnd.google-apps.spreadsheet',
  };
  const boundary = createMultipartBoundary();
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\nContent-Type: text/csv; charset=UTF-8\r\n\r\n${csvContent}\r\n--${boundary}--`;
  const res = await driveFetch(
    token,
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,webViewLink,modifiedTime',
    {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    }
  );
  return (await res.json()) as DriveFileEntry;
}

export async function listDriveAppFiles(token: string): Promise<DriveFileEntry[]> {
  const q = encodeURIComponent('trashed = false');
  const res = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&pageSize=30&orderBy=modifiedTime desc&fields=files(id,name,mimeType,webViewLink,modifiedTime)`
  );
  const json = (await res.json()) as { files?: DriveFileEntry[] };
  return json.files ?? [];
}

/**
 * Escapa celdas CSV y neutraliza inyección de fórmulas en hojas de cálculo (CWE-1236).
 */
export function escapeCsvCell(val: string | number | null | undefined): string {
  let str = String(val ?? '');
  if (/^[\t\r\n ]*[=+\-@]|^[\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildGoogleSheetsCsv(
  tasks: Task[],
  data: WorkspaceData,
  selectedKeys: SheetExportField['key'][],
  includeBom = true
): string {
  const fields = SHEET_EXPORT_FIELDS.filter((f) => selectedKeys.includes(f.key));
  const header = fields.map((f) => escapeCsvCell(f.label)).join(',');

  const rows = tasks.map((task) => {
    const project = data.projects.find((p) => p.id === task.projectId);
    const section = data.sections.find((s) => s.id === task.sectionId);
    const labelNames = task.labelIds
      .map((id) => data.labels.find((l) => l.id === id)?.name)
      .filter(Boolean)
      .join(', ');

    const valueMap: Record<SheetExportField['key'], string | number | null> = {
      title: task.title,
      description: task.description,
      project: project?.name ?? 'Buzón',
      section: section?.name ?? '',
      priority: `P${task.priority}`,
      dueDate: task.dueDate ?? '',
      dueTime: task.dueTime ?? '',
      duration: task.durationMinutes ?? '',
      deadline: task.deadline ?? '',
      recurrence: task.recurrence?.label ?? '',
      labels: labelNames,
      status: task.completed ? 'Completada' : 'Pendiente',
      createdAt: toLocalDateFromIso(task.createdAt),
      completedAt: task.completedAt ? toLocalDateFromIso(task.completedAt) : '',
    };

    return fields.map((f) => escapeCsvCell(valueMap[f.key])).join(',');
  });

  const csv = [header, ...rows].join('\r\n');
  return includeBom ? `\uFEFF${csv}` : csv;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const EVENT_LABELS_ES: Record<ActivityEvent['type'], string> = {
  task_added: 'Tarea añadida',
  task_edited: 'Tarea editada',
  task_completed: 'Tarea completada',
  task_uncompleted: 'Tarea reabierta',
  task_deleted: 'Tarea eliminada',
  comment_added: 'Comentario añadido',
  comment_deleted: 'Comentario eliminado',
};

export function escapeMdCell(val: string | null | undefined): string {
  return String(val ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|');
}

export function exportActivityMarkdown(events: ActivityEvent[], presetLabel: string): string {
  const lines = [
    `# Reporte de actividad: Tasks Done`,
    ``,
    `- **Filtro / Preset:** ${escapeMdCell(presetLabel)}`,
    `- **Generado:** ${new Date().toLocaleString('es-ES')}`,
    `- **Total de eventos:** ${events.length}`,
    ``,
    `| Fecha | Tipo | Tarea | Proyecto | Detalles |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
  ];

  for (const e of events) {
    const dt = escapeMdCell(new Date(e.timestamp).toLocaleString('es-ES'));
    const typeLabel = escapeMdCell(EVENT_LABELS_ES[e.type]);
    const cleanTitle = escapeMdCell(e.taskTitle);
    const cleanProj = escapeMdCell(e.projectName);
    const cleanDetails = escapeMdCell(e.details);
    lines.push(`| ${dt} | ${typeLabel} | ${cleanTitle} | ${cleanProj} | ${cleanDetails} |`);
  }

  return lines.join('\n');
}

export function getActivityEventLabel(type: ActivityEvent['type']): string {
  return EVENT_LABELS_ES[type];
}

export function detectDriveKind(url: string, name = ''): DriveFileKind {
  const lower = `${url} ${name}`.toLowerCase();
  if (lower.includes('/document/') || lower.includes('.doc')) return 'doc';
  if (lower.includes('/spreadsheets/') || lower.includes('.xls') || lower.includes('.csv')) return 'sheet';
  if (lower.includes('/presentation/') || lower.includes('.ppt')) return 'slide';
  if (lower.includes('/forms/')) return 'form';
  if (lower.includes('/folders/')) return 'folder';
  if (lower.includes('.pdf')) return 'pdf';
  return 'file';
}

export function isGoogleDriveHost(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return host === 'drive.google.com' || host === 'docs.google.com';
  } catch {
    return false;
  }
}

export function parseGoogleDriveUrl(
  rawUrl: string,
  customName?: string
): { name: string; url: string; kind: DriveFileKind; driveFileId?: string } | null {
  const safeUrl = sanitizeExternalUrl(rawUrl);
  if (!safeUrl) return null;
  const isGoogle = isGoogleDriveHost(safeUrl);
  const kind = detectDriveKind(safeUrl, customName);
  const idMatch = isGoogle ? safeUrl.match(/\/(?:d|folders)\/([a-zA-Z0-9_-]{10,})/) : null;
  const kindNames: Record<DriveFileKind, string> = {
    doc: 'Documento de Google',
    sheet: 'Hoja de cálculo de Google',
    slide: 'Presentación de Google',
    form: 'Formulario de Google',
    pdf: 'Archivo PDF en Drive',
    folder: 'Carpeta de Google Drive',
    file: 'Archivo de Google Drive',
  };
  return {
    name: customName?.trim() || (isGoogle ? kindNames[kind] : 'Enlace externo'),
    url: safeUrl,
    kind: isGoogle ? kind : 'file',
    driveFileId: idMatch?.[1],
  };
}
