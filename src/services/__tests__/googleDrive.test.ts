import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSeedData } from '../../data/seedData';
import { makeTask } from '../../test/testUtils';
import {
  DriveApiError,
  buildGoogleSheetsCsv,
  escapeCsvCell,
  escapeMdCell,
  exportActivityMarkdown,
  parseGoogleDriveUrl,
  sanitizeExternalUrl,
  setDriveUnauthorizedHandler,
  uploadBackupToDrive,
} from '../googleDrive';

describe('googleDrive', () => {
  const fetchSpy = vi.fn();

  beforeEach(() => {
    fetchSpy.mockReset();
    vi.stubGlobal('fetch', fetchSpy);
    setDriveUnauthorizedHandler(null);
  });

  afterEach(() => {
    setDriveUnauthorizedHandler(null);
    vi.unstubAllGlobals();
  });

  it('neutraliza fórmulas peligrosas en escapeCsvCell y buildGoogleSheetsCsv', () => {
    expect(escapeCsvCell('=1+1')).toBe("'=1+1");
    expect(escapeCsvCell('+CMD|calc')).toBe("'+CMD|calc");
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(escapeCsvCell('\r=1+1')).toBe('"\'\r=1+1"');

    const data = createSeedData(new Date(2026, 11, 22, 10, 0, 0));
    const csv = buildGoogleSheetsCsv(
      [makeTask({ id: 'csv_1', title: '=HYPERLINK("https://evil")' })],
      data,
      ['title'],
      false
    );
    expect(csv).toContain('"\'=HYPERLINK(""https://evil"")"');
  });

  it('escapa barras verticales y saltos de línea en exportActivityMarkdown', () => {
    expect(escapeMdCell('A | B\nC\r\nD')).toBe('A \\| B C D');

    const md = exportActivityMarkdown(
      [
        {
          id: 'ev_1',
          type: 'task_added',
          taskId: 't1',
          taskTitle: 'Titulo | peligroso\nlinea2',
          projectId: 'inbox',
          projectName: 'Buzón | 1',
          details: 'detalle\ncon | pipe',
          timestamp: '2026-12-22T10:00:00.000Z',
        },
      ],
      'Todo | hoy\nfiltro'
    );
    expect(md).toContain('Titulo \\| peligroso linea2');
    expect(md).toContain('Buzón \\| 1');
    expect(md).toContain('detalle con \\| pipe');
    expect(md).toContain('Todo \\| hoy filtro');
  });

  it('valida URLs en sanitizeExternalUrl y parseGoogleDriveUrl', () => {
    expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeExternalUrl('data:text/html,hi')).toBeNull();

    const doc = parseGoogleDriveUrl('https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit');
    expect(doc?.kind).toBe('doc');
    expect(doc?.driveFileId).toBe('1AbCdEfGhIjKlMnOp');

    const sheet = parseGoogleDriveUrl('https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLk/edit');
    expect(sheet?.kind).toBe('sheet');

    const slide = parseGoogleDriveUrl('https://docs.google.com/presentation/d/1SlideIdExample12/edit');
    expect(slide?.kind).toBe('slide');

    const folder = parseGoogleDriveUrl('https://drive.google.com/drive/folders/1FolderIdExample12');
    expect(folder?.kind).toBe('folder');

    expect(parseGoogleDriveUrl('javascript:void(0)')).toBeNull();
  });

  it('genera boundaries multipart aleatorios distintos en cada subida nueva', async () => {
    const data = createSeedData(new Date(2026, 11, 22, 10, 0, 0));
    const boundaries: string[] = [];

    fetchSpy.mockImplementation(async (url: string, init?: RequestInit) => {
      if (url.includes('uploadType=multipart')) {
        const ct = (init?.headers as Record<string, string>)['Content-Type'];
        const match = ct.match(/boundary=(.+)$/);
        if (match) boundaries.push(match[1]);
        return new Response(JSON.stringify({ id: 'file_created_1' }), { status: 200 });
      }
      if (url.includes('application%2Fvnd.google-apps.folder')) {
        return new Response(JSON.stringify({ files: [{ id: 'folder_123456' }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    });

    await uploadBackupToDrive('tok_1', data);
    await uploadBackupToDrive('tok_1', data);

    expect(boundaries.length).toBe(2);
    expect(boundaries[0]).not.toBe(boundaries[1]);
  });

  it('dispara unauthorizedHandler y lanza DriveApiError ante HTTP 401', async () => {
    const onUnauth = vi.fn();
    setDriveUnauthorizedHandler(onUnauth);
    fetchSpy.mockResolvedValue(new Response(JSON.stringify({ error: 'expired' }), { status: 401 }));

    const data = createSeedData(new Date(2026, 11, 22, 10, 0, 0));
    await expect(uploadBackupToDrive('tok_expired', data)).rejects.toBeInstanceOf(DriveApiError);
    expect(onUnauth).toHaveBeenCalledTimes(1);
  });
});
