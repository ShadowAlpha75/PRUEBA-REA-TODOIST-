import React, { useEffect, useState } from 'react';
import { Check, LayoutTemplate, Star, X } from 'lucide-react';
import { ProjectTemplateKey, useApp } from '../context/AppContext';
import { PROJECT_COLORS, Project, ViewLayout } from '../types/models';

interface ProjectModalProps {
  open: boolean;
  initialParentId?: string | null;
  editingProject?: Project | null;
  onClose: () => void;
}

const TEMPLATES: Array<{ key: ProjectTemplateKey; title: string; desc: string }> = [
  { key: 'blank', title: 'En blanco', desc: 'Empieza sin secciones.' },
  { key: 'project-tracking', title: 'Seguimiento', desc: 'Backlog · En progreso · Bloqueado · Listo' },
  { key: 'weekly-planning', title: 'Plan semanal', desc: 'Lunes–Miércoles · Jueves–Viernes · Finde' },
  { key: 'product-launch', title: 'Lanzamiento', desc: 'Investigación · Diseño · QA y lanzamiento' },
  { key: 'eisenhower', title: 'Eisenhower', desc: '4 columnas por urgencia/importancia' },
];

export const ProjectModal: React.FC<ProjectModalProps> = ({
  open,
  initialParentId = null,
  editingProject = null,
  onClose,
}) => {
  const { data, addProject, updateProject, setNav } = useApp();
  const [name, setName] = useState('');
  const [color, setColor] = useState('#246FE0');
  const [parentId, setParentId] = useState<string>('');
  const [isFavorite, setIsFavorite] = useState(false);
  const [viewLayout, setViewLayout] = useState<ViewLayout>('list');
  const [template, setTemplate] = useState<ProjectTemplateKey>('blank');

  useEffect(() => {
    if (!open) return;
    if (editingProject) {
      setName(editingProject.name);
      setColor(editingProject.color);
      setParentId(editingProject.parentId ?? '');
      setIsFavorite(editingProject.isFavorite);
      setViewLayout(editingProject.viewLayout);
      setTemplate('blank');
    } else {
      setName('');
      setColor('#246FE0');
      setParentId(initialParentId ?? '');
      setIsFavorite(false);
      setViewLayout('list');
      setTemplate('blank');
    }
  }, [open, editingProject, initialParentId]);

  if (!open) return null;

  const possibleParents = data.projects.filter(
    (p) => !p.isInbox && !p.archived && p.id !== editingProject?.id
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editingProject) {
      updateProject(editingProject.id, {
        name: name.trim(),
        color,
        parentId: parentId || null,
        isFavorite,
        viewLayout,
      });
    } else {
      const created = addProject(
        {
          name: name.trim(),
          color,
          icon: 'hash',
          parentId: parentId || null,
          isFavorite,
          viewLayout,
        },
        template
      );
      setNav({ kind: 'project', projectId: created.id });
    }
    onClose();
  };

  return (
    <div className="modal-overlay" onClick={onClose} role="dialog" aria-modal="true">
      <form className="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {editingProject ? 'Editar proyecto' : 'Añadir proyecto'}
          </h2>
          <button type="button" className="icon-btn sm" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div className="field">
            <label htmlFor="proj-name-input">Nombre</label>
            <input
              id="proj-name-input"
              autoFocus
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Marketing 2027, Hogar, Curso React..."
              maxLength={60}
              required
            />
          </div>

          <div className="field">
            <label>Color</label>
            <div className="color-grid">
              {PROJECT_COLORS.map((c) => (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  className={`color-swatch ${color === c.hex ? 'selected' : ''}`}
                  style={{ background: c.hex }}
                  onClick={() => setColor(c.hex)}
                >
                  {color === c.hex && <Check size={12} color="#fff" strokeWidth={3} />}
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="field">
              <label htmlFor="proj-parent-select">Proyecto padre (subproyecto)</label>
              <select
                id="proj-parent-select"
                className="select"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
              >
                <option value="">Ninguno (nivel raíz)</option>
                {possibleParents.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="proj-layout-select">Vista predeterminada</label>
              <select
                id="proj-layout-select"
                className="select"
                value={viewLayout}
                onChange={(e) => setViewLayout(e.target.value as ViewLayout)}
              >
                <option value="list">Lista</option>
                <option value="board">Tablero (Kanban)</option>
                <option value="calendar">Calendario</option>
              </select>
            </div>
          </div>

          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              fontSize: 13,
              cursor: 'pointer',
              marginBottom: editingProject ? 0 : 14,
            }}
          >
            <input
              type="checkbox"
              checked={isFavorite}
              onChange={(e) => setIsFavorite(e.target.checked)}
            />
            <Star size={14} color={isFavorite ? '#EB8909' : 'var(--text-tertiary)'} />
            Añadir a favoritos
          </label>

          {!editingProject && (
            <div className="field" style={{ marginBottom: 0 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <LayoutTemplate size={13} /> Plantilla inicial
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8 }}>
                {TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.key}
                    type="button"
                    onClick={() => {
                      setTemplate(tpl.key);
                      if (tpl.key !== 'blank') setViewLayout('board');
                    }}
                    style={{
                      textAlign: 'left',
                      padding: '8px 10px',
                      borderRadius: 6,
                      border:
                        template === tpl.key
                          ? '1.5px solid var(--accent)'
                          : '1px solid var(--border-subtle)',
                      background:
                        template === tpl.key ? 'var(--accent-soft)' : 'var(--bg-surface-muted)',
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: 12.5 }}>{tpl.title}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                      {tpl.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" id="btn-save-project" className="btn btn-primary" disabled={!name.trim()}>
            {editingProject ? 'Guardar cambios' : 'Crear proyecto'}
          </button>
        </div>
      </form>
    </div>
  );
};
