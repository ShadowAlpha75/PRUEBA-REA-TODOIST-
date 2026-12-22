import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Download,
  ExternalLink,
  FileSpreadsheet,
  HardDrive,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  SHEET_EXPORT_FIELDS,
  SheetExportField,
  buildGoogleSheetsCsv,
  downloadTextFile,
  exportToGoogleSheetsInDrive,
  getEffectiveDriveClientId,
  requestDriveAccessToken,
  restoreBackupFromDrive,
  uploadBackupToDrive,
} from '../services/googleDrive';
import { WorkspaceData } from '../types/models';

export const DriveSyncView: React.FC = () => {
  const {
    data,
    driveToken,
    setDriveToken,
    updateSettings,
    replaceWorkspaceData,
    setSelectedTaskId,
    pushToast,
  } = useApp();

  const [clientIdInput, setClientIdInput] = useState(
    data.settings.googleDrive.clientId ?? ''
  );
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
    const out: Array<{ taskId: string; taskTitle: string; att: (typeof data.tasks)[number]['attachments'][number] }> = [];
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
      if (clientIdInput.trim() !== (data.settings.googleDrive.clientId ?? '')) {
        updateSettings({
          googleDrive: { ...data.settings.googleDrive, clientId: clientIdInput.trim() },
        });
      }
      const token = await requestDriveAccessToken(effectiveClientId);
      setDriveToken(token);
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
      pushToast('Respaldo sincronizado en carpeta "Tasks Done" de Google Drive');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Error al subir respaldo a Drive.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!driveToken) return;
    setBusy(true);
    setStatusError(null);
    try {
      const restored = await restoreBackupFromDrive(driveToken);
      await replaceWorkspaceData(restored, true);
      pushToast('Espacio de trabajo restaurado desde Google Drive');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Error al restaurar desde Drive.');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSheets = async (toDrive: boolean) => {
    const csv = buildGoogleSheetsCsv(tasksForExport, data, selectedFields, true);
    const projLabel =
      exportProjectId === 'all'
        ? 'Todos los proyectos'
        : data.projects.find((p) => p.id === exportProjectId)?.name ?? 'Proyecto';
    const fileTitle = `Tasks Done — ${projLabel} (${new Date().toISOString().slice(0, 10)})`;

    if (toDrive) {
      if (!driveToken) {
        setStatusError('Conecta tu cuenta de Google Drive primero para crear la hoja directamente allí.');
        return;
      }
      setBusy(true);
      setStatusError(null);
      try {
        const entry = await exportToGoogleSheetsInDrive(driveToken, fileTitle, csv);
        if (entry.webViewLink) setLastSheetUrl(entry.webViewLink);
        pushToast(`Google Sheet "${entry.name}" creado en Drive`);
      } catch (err) {
        setStatusError(err instanceof Error ? err.message : 'Error al exportar a Google Sheets.');
      } finally {
        setBusy(false);
      }
    } else {
      downloadTextFile(`${fileTitle}.csv`, csv, 'text/csv;charset=utf-8');
      pushToast('Archivo CSV descargado (listo para abrir en Google Sheets)');
    }
  };

  const handleDownloadJson = () => {
    downloadTextFile(
      `tasks-done-respaldo-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(data, null, 2),
      'application/json'
    );
    pushToast('Respaldo JSON descargado');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WorkspaceData;
      if (!Array.isArray(parsed.projects) || !Array.isArray(parsed.tasks)) {
        throw new Error('El archivo JSON no tiene la estructura de Tasks Done.');
      }
      await replaceWorkspaceData(parsed, true);
      pushToast('Respaldo JSON importado correctamente');
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'No se pudo leer el respaldo JSON.');
    }
    e.target.value = '';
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
            <HardDrive size={24} color="#299438" /> Integración con Google Drive
          </h1>
          <p className="view-subtitle">
            Respalda tus tareas en la carpeta <strong>"Tasks Done"</strong> de Drive, exporta proyectos a{' '}
            <strong>Google Sheets</strong> y consulta tus archivos vinculados.
          </p>
        </div>
      </div>

      {statusError && (
        <div className="alert-banner danger" style={{ marginBottom: 14 }}>
          {statusError}
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        {/* Conexión OAuth 2.0 */}
        <section className="panel-card">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <h2 style={{ margin: 0, fontSize: 15 }}>Sincronización OAuth 2.0 (Drive API v3)</h2>
            <span className={`chip ${driveToken ? 'success' : 'warning'}`}>
              {driveToken ? 'Conectado' : 'Sin conectar'}
            </span>
          </div>

          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 0 }}>
            Usa el permiso mínimo <code>drive.file</code> (solo accede a archivos creados por Tasks Done).
            {data.settings.googleDrive.lastSyncAt && (
              <>
                <br />
                Última sincronización:{' '}
                <strong>{new Date(data.settings.googleDrive.lastSyncAt).toLocaleString('es-ES')}</strong>
              </>
            )}
          </p>

          <div className="field">
            <label htmlFor="drive-client-id">Google OAuth Client ID (opcional si usas .env)</label>
            <input
              id="drive-client-id"
              className="input"
              value={clientIdInput}
              onChange={(e) => setClientIdInput(e.target.value)}
              placeholder={
                import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID
                  ? 'Cargado desde VITE_GOOGLE_DRIVE_CLIENT_ID'
                  : '123456-abc.apps.googleusercontent.com'
              }
            />
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
            {!driveToken ? (
              <button
                type="button"
                id="btn-connect-drive"
                className="btn btn-primary btn-sm"
                onClick={() => void handleConnect()}
                disabled={busy}
              >
                <HardDrive size={14} /> Conectar Google Drive
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleUploadBackup()}
                  disabled={busy}
                >
                  <CloudUpload size={14} /> Subir respaldo a Drive
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleRestoreBackup()}
                  disabled={busy}
                >
                  <RefreshCw size={14} /> Restaurar desde Drive
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setDriveToken(null)}
                >
                  Desconectar
                </button>
              </>
            )}
          </div>

          <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
              Respaldo manual (disponible sin OAuth)
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadJson}>
                <Download size={14} /> Exportar JSON
              </button>
              <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={14} /> Importar JSON
                <input type="file" accept=".json,application/json" hidden onChange={(e) => void handleImportJson(e)} />
              </label>
            </div>
          </div>
        </section>

        {/* Exportador a Google Sheets */}
        <section className="panel-card">
          <h2 style={{ margin: '0 0 10px', fontSize: 15, display: 'flex', alignItems: 'center', gap: 7 }}>
            <FileSpreadsheet size={16} color="#299438" /> Exportar a Google Sheets / CSV
          </h2>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 10, alignItems: 'end', marginBottom: 12 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="export-proj-select">Origen de datos</label>
              <select
                id="export-proj-select"
                className="select"
                value={exportProjectId}
                onChange={(e) => setExportProjectId(e.target.value)}
              >
                <option value="all">Todos los proyectos ({data.tasks.length} tareas)</option>
                {data.projects
                  .filter((p) => !p.archived)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
            </div>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, paddingBottom: 8, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={includeCompleted}
                onChange={(e) => setIncludeCompleted(e.target.checked)}
              />
              Incluir completadas
            </label>
          </div>

          <div className="field">
            <label>Columnas a incluir ({selectedFields.length})</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {SHEET_EXPORT_FIELDS.map((f) => {
                const active = selectedFields.includes(f.key);
                return (
                  <button
                    key={f.key}
                    type="button"
                    className={`chip ${active ? 'success' : ''}`}
                    style={{ cursor: 'pointer', padding: '4px 9px' }}
                    onClick={() => toggleField(f.key)}
                  >
                    {active && <CheckCircle2 size={11} />}
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ fontSize: 11.5, color: 'var(--text-tertiary)', marginBottom: 6 }}>
            Vista previa ({tasksForExport.length} filas totales):
          </div>
          <pre
            style={{
              margin: '0 0 12px',
              padding: 10,
              borderRadius: 6,
              background: 'var(--bg-surface-muted)',
              border: '1px solid var(--border-subtle)',
              fontSize: 11,
              overflowX: 'auto',
              maxHeight: 130,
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
              <Download size={14} /> Descargar CSV para Sheets
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={selectedFields.length === 0 || busy}
              onClick={() => void handleExportSheets(true)}
            >
              <FileSpreadsheet size={14} /> Crear Google Sheet en Drive
            </button>
          </div>

          {lastSheetUrl && (
            <div className="alert-banner success" style={{ marginTop: 10 }}>
              <a href={lastSheetUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                <ExternalLink size={13} /> Abrir hoja recién creada en Google Drive
              </a>
            </div>
          )}
        </section>
      </div>

      {/* Archivos vinculados en tareas */}
      <section className="panel-card" style={{ marginTop: 16 }}>
        <h2 style={{ margin: '0 0 10px', fontSize: 15 }}>
          Archivos de Google Drive vinculados en tareas ({allAttachments.length})
        </h2>
        {allAttachments.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>
            Aún no hay archivos vinculados. Abre cualquier tarea para pegar un enlace de Google Docs, Sheets, Slides o Drive.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {allAttachments.map(({ taskId, taskTitle, att }) => (
              <div
                key={att.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-surface-muted)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <a
                    href={att.url}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontWeight: 600, fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <ExternalLink size={13} /> {att.name}
                  </a>
                  <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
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
                <span className="chip">{att.kind.toUpperCase()}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
