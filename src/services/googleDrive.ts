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

export function getEffectiveDriveClientId(overrideId?: string): string {
  const envClientId = import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID?.trim();
  if (envClientId) return envClientId;
  return (overrideId ?? '').trim();
}

export function requestDriveAccessToken(clientId: string): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!clientId) {
      reject(
        new Error(
          'Añade la clave de conexión de Google en la sección de configuración avanzada para vincular tu Drive.'
        )
      );
      return;
    }
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error('El servicio de acceso de Google aún no está listo. Inténtalo en unos segundos.'));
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
        resolve(resp.access_token);
      },
      error_callback: (err) => {
        reject(new Error(err.message || 'Acceso a Google Drive cancelado o bloqueado.'));
      },
    });
    tokenClient.requestAccessToken({ prompt: '' });
  });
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
    const text = await res.text();
    throw new Error(`No se pudo completar la operación en Google Drive (${res.status}): ${text.slice(0, 160)}`);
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
  const q = encodeURIComponent(
    `name = '${BACKUP_FILE_NAME}' and '${folderId}' in parents and trashed = false`
  );
  const searchRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)`
  );
  const existing = (await searchRes.json()) as { files?: { id: string }[] };
  const payload = JSON.stringify(data, null, 2);

  let fileId: string;
  if (existing.files && existing.files.length > 0) {
    fileId = existing.files[0].id;
    await driveFetch(
      token,
      `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=media`,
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
    const boundary = '-------tasksDoneBoundary';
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
  const q = encodeURIComponent(
    `name = '${BACKUP_FILE_NAME}' and '${folderId}' in parents and trashed = false`
  );
  const searchRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,modifiedTime)`
  );
  const json = (await searchRes.json()) as { files?: { id: string }[] };
  if (!json.files || json.files.length === 0) {
    throw new Error('No se encontró ninguna copia previa en tu carpeta "Tasks Done" de Google Drive.');
  }
  const fileRes = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files/${json.files[0].id}?alt=media`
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
  const boundary = '-------tasksDoneSheetsBoundary';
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

function escapeCsvCell(val: string | number | null | undefined): string {
  const str = String(val ?? '');
  if (str.includes('"') || str.includes(',') || str.includes('\n')) {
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

export function exportActivityMarkdown(events: ActivityEvent[], presetLabel: string): string {
  const lines = [
    `# Reporte de actividad: Tasks Done`,
    ``,
    `- **Filtro / Preset:** ${presetLabel}`,
    `- **Generado:** ${new Date().toLocaleString('es-ES')}`,
    `- **Total de eventos:** ${events.length}`,
    ``,
    `| Fecha | Tipo | Tarea | Proyecto | Detalles |`,
    `| :--- | :--- | :--- | :--- | :--- |`,
  ];

  for (const e of events) {
    const dt = new Date(e.timestamp).toLocaleString('es-ES');
    const cleanTitle = e.taskTitle.replace(/\|/g, '\\|');
    const cleanDetails = (e.details ?? '').replace(/\|/g, '\\|');
    lines.push(`| ${dt} | ${EVENT_LABELS_ES[e.type]} | ${cleanTitle} | ${e.projectName} | ${cleanDetails} |`);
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

export function parseGoogleDriveUrl(
  rawUrl: string,
  customName?: string
): { name: string; url: string; kind: DriveFileKind; driveFileId?: string } | null {
  const safeUrl = sanitizeExternalUrl(rawUrl);
  if (!safeUrl) return null;
  const kind = detectDriveKind(safeUrl, customName);
  const idMatch = safeUrl.match(/\/(?:d|folders)\/([a-zA-Z0-9_-]{10,})/);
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
    name: customName?.trim() || kindNames[kind],
    url: safeUrl,
    kind,
    driveFileId: idMatch?.[1],
  };
}
