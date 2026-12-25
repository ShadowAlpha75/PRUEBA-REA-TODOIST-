import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  CloudUpload,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HardDrive,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getTodayStr } from '../lib/dateUtils';
import { sanitizeWorkspaceImport } from '../services/dataRepository';
import {
  DRIVE_KIND_LABELS_ES,
  SHEET_EXPORT_FIELDS,
  buildGoogleSheetsCsv,
  downloadTextFile,
  exportToGoogleSheetsInDrive,
  getEffectiveDriveClientId,
  loadGoogleIdentityScript,
  requestDriveAccessToken,
  restoreBackupFromDrive,
  revokeDriveAccessToken,
  sanitizeExternalUrl,
  uploadBackupToDrive,
} from '../services/googleDrive';
import type { SheetExportField } from '../services/googleDrive';

export const DriveSyncView: React.FC = () => {
  const {
    data,
    driveToken,
    setDriveSession,
    updateSettings,
    replaceWorkspaceData,
    setSelectedTaskId,
    requestConfirm,
    pushToast,
  } = useApp();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [clientIdInput, setClientIdInput] = useState(data.settings.googleDrive.clientId ?? '');
  const [busy, setBusy] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [exportProjectId, setExportProjectId] = useState<string>('all');
  const [includeCompleted, setIncludeCompleted] = useState(true);
  const [selectedFields, setSelectedFields] = useState<SheetExportField['key'][]>([
    'title',
    'project',
    'section',
    'priority',
    'dueDate',
    'deadline',
    'labels',
    'status',
  ]);
  const [lastSheetUrl, setLastSheetUrl] = useState<string | null>(null);

  const effectiveClientId = getEffectiveDriveClientId(clientIdInput);
  const todayStr = getTodayStr();

  useEffect(() => {
    setClientIdInput(data.settings.googleDrive.clientId ?? '');
  }, [data.settings.googleDrive.clientId]);

  useEffect(() => {
    void loadGoogleIdentityScript().catch(() => {
      // Se reintentará al pulsar Conectar Google Drive
    });
  }, []);

  const tasksForExport = useMemo(() => {
    return data.tasks.filter((t) => {
      if (exportProjectId !== 'all' && t.projectId !== exportProjectId) return false;
      if (!includeCompleted && t.completed) return false;
      return true;
    });
  }, [data.tasks, exportProjectId, includeCompleted]);

  const csvPreview = useMemo(() => {
    return buildGoogleSheetsCsv(tasksForExport.slice(0, 5), data, selectedFields, false);
  }, [tasksForExport, data, selectedFields]);

  const allAttachments = useMemo(() => {
    const out: Array<{
      taskId: string;
      taskTitle: string;
      att: (typeof data.tasks)[number]['attachments'][number];
    }> = [];
    for (const t of data.tasks) {
      for (const att of t.attachments) {
        out.push({ taskId: t.id, taskTitle: t.title, att });
      }
    }
    return out;
  }, [data.tasks]);

  const handleConnect = async () => {
    setStatusError(null);
    setBusy(true);
    try {
      const trimmedId = clientIdInput.trim().slice(0, 200);
      if (trimmedId !== (data.settings.googleDrive.clientId ?? '')) {
        updateSettings({
          googleDrive: { ...data.settings.googleDrive, clientId: trimmedId || undefined },
        });
      }
      const session = await requestDriveAccessToken(effectiveClientId);
      setDriveSession(session.accessToken, session.expiresAt);
      pushToast('Conectado correctamente con Google Drive');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'No se pudo conectar con Google Drive.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadBackup = async () => {
    if (!driveToken) return;
    setBusy(true);
    setStatusError(null);
    try {
      const res = await uploadBackupToDrive(driveToken, data);
      updateSettings({
        googleDrive: {
          ...data.settings.googleDrive,
          folderId: res.folderId,
          backupFileId: res.fileId,
          lastSyncAt: res.syncedAt,
        },
      });
      pushToast('Respaldo guardado en la carpeta "Tasks Done" de Google Drive');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Error al subir respaldo a Drive.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreBackup = () => {
    if (!driveToken) return;
    requestConfirm({
      title: 'Restaurar desde Google Drive',
      message:
        'Se reemplazarán tus tareas y proyectos actuales por la copia guardada en Google Drive.',
      confirmLabel: 'Restaurar copia',
      danger: true,
      onConfirm: () => {
        void (async () => {
          setBusy(true);
          setStatusError(null);
          try {
            const raw = await restoreBackupFromDrive(driveToken);
            const clean = sanitizeWorkspaceImport(raw);
            await replaceWorkspaceData(clean, true);
            pushToast('Espacio de trabajo restaurado desde Google Drive');
          } catch (err) {
            setStatusError(err instanceof Error ? err.message : 'Error al restaurar desde Drive.');
          } finally {
            setBusy(false);
          }
        })();
      },
    });
  };

  const handleExportSheets = async (toDrive: boolean) => {
    const csv = buildGoogleSheetsCsv(tasksForExport, data, selectedFields, true);
    const projLabel =
      exportProjectId === 'all'
        ? 'Todos los proyectos'
        : data.projects.find((p) => p.id === exportProjectId)?.name ?? 'Proyecto';
    const fileTitle = `Tasks Done: ${projLabel} (${todayStr})`;

    if (toDrive) {
      if (!driveToken) {
        setStatusError('Conecta tu cuenta de Google Drive primero para crear la hoja allí.');
        return;
      }
      setBusy(true);
      setStatusError(null);
      try {
        const entry = await exportToGoogleSheetsInDrive(driveToken, fileTitle, csv);
        if (entry.webViewLink) setLastSheetUrl(entry.webViewLink);
        pushToast(`Hoja "${entry.name}" creada en Drive`);
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Error al exportar a Google Sheets.');
      } finally {
        setBusy(false);
      }
    } else {
      downloadTextFile(`${fileTitle}.csv`, csv, 'text/csv;charset=utf-8');
      pushToast('Archivo CSV descargado');
    }
  };

  const handleDownloadJson = () => {
    const exportPayload = {
      ...data,
      settings: {
        ...data.settings,
        googleDrive: {
          ...data.settings.googleDrive,
          clientId: undefined,
        },
      },
    };
    downloadTextFile(
      `tasks-done-respaldo-${todayStr}.json`,
      JSON.stringify(exportPayload, null, 2),
      'application/json'
    );
    pushToast('Respaldo JSON descargado');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setStatusError('El archivo supera el límite máximo permitido de 5 MB.');
      return;
    }
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;
      const clean = sanitizeWorkspaceImport(raw);
      requestConfirm({
        title: 'Importar respaldo JSON',
        message: `El archivo contiene ${clean.projects.length} proyectos y ${clean.tasks.length} tareas. Reemplazará tus datos actuales.`,
        confirmLabel: 'Importar respaldo',
        danger: true,
        onConfirm: () => {
          void replaceWorkspaceData(clean, true)
            .then(() => pushToast('Respaldo JSON importado correctamente'))
            .catch((err: Error) => setStatusError(err.message));
        },
      });
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'No se pudo leer el respaldo JSON.');
    }
  };

  const toggleField = (key: SheetExportField['key']) => {
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  return (
    <div className="view-container wide">
      <div className="view-header">
        <div>
          <h1 className="view-title">
            <HardDrive size={22} color="var(--success)" aria-hidden="true" /> Google Drive
          </h1>
          <p className="view-subtitle">
            Guarda copias de seguridad en tu carpeta "Tasks Done", exporta a Google Sheets y accede a
            los archivos vinculados en tus tareas.
          </p>
        </div>
      </div>

      {statusError && (
        <div role="alert" className="alert-banner danger" style={{ marginBottom: 14 }}>
          {statusError}
        </div>
      )}

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 16,
        }}
      >
        <section className="panel-card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 'var(--text-heading)' }}>
              Copia en la nube
            </h2>
            <span className={`chip ${driveToken ? 'success' : 'warning'}`}>
              {driveToken ? 'Conectado' : 'Sin conectar'}
            </span>
          </div>

          <p style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)', marginTop: 0 }}>
            Tasks Done solo accede a los archivos que crea dentro de tu propia carpeta.
            {data.settings.googleDrive.lastSyncAt && (
              <>
                <br />
                Última copia:{' '}
                <strong>
                  {new Date(data.settings.googleDrive.lastSyncAt).toLocaleString('es-ES')}
                </strong>
              </>
            )}
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            {!driveToken ? (
              <button
                type="button"
                id="btn-connect-drive"
                className="btn btn-primary btn-sm"
                onClick={() => void handleConnect()}
                disabled={busy}
              >
                <HardDrive size={14} aria-hidden="true" /> Conectar Google Drive
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleUploadBackup()}
                  disabled={busy}
                >
                  <CloudUpload size={14} aria-hidden="true" /> Guardar copia
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleRestoreBackup}
                  disabled={busy}
                >
                  <RefreshCw size={14} aria-hidden="true" /> Restaurar
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    revokeDriveAccessToken(driveToken);
                    setDriveSession(null, null);
                  }}
                >
                  Desconectar
                </button>
              </>
            )}
          </div>

          <div className="toggle-row" style={{ marginBottom: 12 }}>
            <div className="toggle-row-text">
              <span className="toggle-row-title">Copia automática mientras Drive esté conectado</span>
              <span className="toggle-row-desc">
                Actualiza el respaldo en Drive tras tus cambios (con espera breve).
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={data.settings.googleDrive.autoBackup}
              aria-label="Copia automática en Google Drive"
              className="toggle-switch"
              onClick={() =>
                updateSettings({
                  googleDrive: {
                    ...data.settings.googleDrive,
                    autoBackup: !data.settings.googleDrive.autoBackup,
                  },
                })
              }
            >
              <span className="toggle-switch-thumb" />
            </button>
          </div>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
            <div style={{ fontSize: 'var(--text-sm)', fontWeight: 600, marginBottom: 8 }}>
              Copia local en archivo
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadJson}>
                <Download size={14} aria-hidden="true" /> Descargar respaldo
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => void handleImportJson(e)}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={14} aria-hidden="true" /> Importar respaldo
              </button>
            </div>
          </div>

          <details className="advanced-details">
            <summary>
              <ChevronDown size={14} aria-hidden="true" /> Configuración avanzada
            </summary>
            <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
              <label htmlFor="drive-client-id">Clave de acceso de Google (OAuth Client ID)</label>
              <input
                id="drive-client-id"
                className="input mono-input"
                maxLength={200}
                value={clientIdInput}
                onChange={(e) => setClientIdInput(e.target.value)}
                placeholder={
                  import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID
                    ? 'Configurada automáticamente'
                    : '123456-abc.apps.googleusercontent.com'
                }
              />
            </div>
          </details>
        </section>

        <section className="panel-card">
          <h2
            style={{
              margin: '0 0 12px',
              fontSize: 'var(--text-heading)',
              display: 'flex',
              alignItems: 'center',
              gap: 7,
            }}
          >
            <FileSpreadsheet size={16} color="var(--success)" aria-hidden="true" /> Exportar a hojas
            de cálculo
          </h2>

          <div className="form-grid-2" style={{ alignItems: 'end', marginBottom: 12 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="export-proj-select">Origen de datos</label>
              <select
                id="export-proj-select"
                className="select"
                value={exportProjectId}
                onChange={(e) => setExportProjectId(e.target.value)}
              >
                <option value="all">Todos los proyectos ({data.tasks.length})</option>
                {data.projects
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                fontSize: 'var(--text-sm)',
                paddingBottom: 9,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={includeCompleted}
                onChange={(e) => setIncludeCompleted(e.target.checked)}
              />
              Incluir completadas
            </label>
          </div>

          <div className="field">
            <label>Columnas ({selectedFields.length})</label>
            <div className="form-grid-2" style={{ gap: '6px 12px' }}>
              {SHEET_EXPORT_FIELDS.map((f) => {
                const active = selectedFields.includes(f.key);
                return (
                  <label
                    key={f.key}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 7,
                      fontSize: 'var(--text-sm)',
                      fontWeight: 400,
                      color: 'var(--text-primary)',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleField(f.key)}
                    />
                    {f.label}
                  </label>
                );
              })}
            </div>
          </div>

          <div
            style={{
              fontSize: 'var(--text-sm)',
              color: 'var(--text-secondary)',
              marginBottom: 6,
            }}
          >
            Vista previa ({tasksForExport.length} filas):
          </div>
          <pre
            className="mono-input"
            style={{
              margin: '0 0 12px',
              padding: 10,
              borderRadius: 7,
              background: 'var(--bg-surface-muted)',
              border: '1px solid var(--border-subtle)',
              overflowX: 'auto',
              maxHeight: 132,
              whiteSpace: 'pre',
            }}
          >
            {csvPreview || 'Selecciona al menos una columna.'}
          </pre>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              id="btn-download-sheets-csv"
              className="btn btn-secondary btn-sm"
              disabled={selectedFields.length === 0}
              onClick={() => void handleExportSheets(false)}
            >
              <Download size={14} aria-hidden="true" /> Descargar CSV
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={selectedFields.length === 0 || busy}
              onClick={() => void handleExportSheets(true)}
            >
              <FileSpreadsheet size={14} aria-hidden="true" /> Crear en Drive
            </button>
          </div>

          {lastSheetUrl && (() => {
            const safeSheetUrl = sanitizeExternalUrl(lastSheetUrl);
            if (!safeSheetUrl) return null;
            return (
              <div className="alert-banner success" style={{ marginTop: 10 }}>
                <a
                  href={safeSheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}
                >
                  <ExternalLink size={14} aria-hidden="true" /> Abrir hoja en Google Drive
                </a>
              </div>
            );
          })()}
        </section>
      </div>

      <section style={{ marginTop: 24 }}>
        <h2
          style={{
            margin: '0 0 8px',
            fontSize: 'var(--text-heading)',
            paddingBottom: 8,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          Archivos vinculados en tareas ({allAttachments.length})
        </h2>
        {allAttachments.length === 0 ? (
          <p style={{ fontSize: 'var(--text-body)', color: 'var(--text-secondary)' }}>
            Aún no hay archivos vinculados. Abre una tarea para añadir un enlace de Docs, Sheets,
            Slides o Drive.
          </p>
        ) : (
          <div>
            {allAttachments.map(({ taskId, taskTitle, att }) => {
              const safeAttUrl = sanitizeExternalUrl(att.url);
              return (
                <div key={att.id} className="flat-row">
                  <div style={{ minWidth: 0 }}>
                    {safeAttUrl ? (
                      <a
                        href={safeAttUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          fontWeight: 600,
                          fontSize: 'var(--text-body)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <ExternalLink size={14} aria-hidden="true" /> {att.name}
                      </a>
                    ) : (
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: 'var(--text-body)',
                          color: 'var(--text-tertiary)',
                        }}
                      >
                        {att.name} (enlace inválido)
                      </span>
                    )}
                    <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                      Tarea:{' '}
                      <button
                        type="button"
                        style={{ color: 'var(--accent-text)', textDecoration: 'underline' }}
                        onClick={() => setSelectedTaskId(taskId)}
                      >
                        {taskTitle}
                      </button>
                    </div>
                  </div>
                  <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>
                    {DRIVE_KIND_LABELS_ES[att.kind]}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
