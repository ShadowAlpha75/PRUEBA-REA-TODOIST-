import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, LayoutTemplate, Star, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { ProjectTemplateKey } from '../context/AppContext';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { getDescendantProjectIds } from '../lib/projectUtils';
import { SPRING_UI } from '../lib/physics';
import { PROJECT_COLORS } from '../types/models';
import type { Project, ViewLayout } from '../types/models';

interface ProjectModalProps {
  open: boolean;
  initialParentId?: string | null;
  editingProject?: Project | null;
  onClose: () => void;
}

const TEMPLATES: Array<{ key: ProjectTemplateKey; title: string; desc: string }> = [
  { key: 'blank', title: 'En blanco', desc: 'Empieza sin secciones.' },
  { key: 'project-tracking', title: 'Seguimiento', desc: 'Pendiente, En progreso, Bloqueado, Listo' },
  { key: 'weekly-planning', title: 'Plan semanal', desc: 'Lunes a miércoles, Jueves a viernes, Finde' },
  { key: 'product-launch', title: 'Lanzamiento', desc: 'Investigación, Diseño y pruebas' },
  { key: 'eisenhower', title: 'Eisenhower', desc: '4 columnas por urgencia e importancia' },
];

export const ProjectModal: React.FC<ProjectModalProps> = ({
  open,
  initialParentId = null,
  editingProject = null,
  onClose,
}) => {
  const { data, addProject, updateProject, setNav, pushEscapeHandler } = useApp();
  const [name, setName] = useState('');
  const [color, setColor] = useState('#1d4ed8');
  const [parentId, setParentId] = useState<string>('');
  const [isFavorite, setIsFavorite] = useState(false);
  const [viewLayout, setViewLayout] = useState<ViewLayout>('list');
  const [template, setTemplate] = useState<ProjectTemplateKey>('blank');
  const cardRef = useRef<HTMLFormElement>(null);

  useFocusTrap(cardRef, open);

  useEffect(() => {
    if (!open) return undefined;
    return pushEscapeHandler(onClose);
  }, [open, onClose, pushEscapeHandler]);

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
      setColor('#1d4ed8');
      setParentId(initialParentId ?? '');
      setIsFavorite(false);
      setViewLayout('list');
      setTemplate('blank');
    }
  }, [open, editingProject, initialParentId]);

  const forbiddenParentIds = editingProject
    ? getDescendantProjectIds(editingProject.id, data.projects)
    : new Set<string>();

  const possibleParents = data.projects.filter(
    (p) => !p.isInbox && !p.archived && !forbiddenParentIds.has(p.id)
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
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.form
            ref={cardRef}
            className="modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-modal-title"
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 6 }}
            transition={SPRING_UI}
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <h2 id="project-modal-title" className="modal-title">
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
                  data-autofocus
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
                      aria-label={c.name}
                      aria-pressed={color === c.hex}
                      className={`color-swatch ${color === c.hex ? 'selected' : ''}`}
                      style={{ background: c.hex }}
                      onClick={() => setColor(c.hex)}
                    >
                      {color === c.hex && <Check size={12} color="#fff" strokeWidth={3} />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="proj-parent-select">Proyecto padre</label>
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

              <div className="toggle-row" style={{ marginBottom: editingProject ? 0 : 12 }}>
                <span
                  className="toggle-row-title"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Star
                    size={15}
                    color={isFavorite ? 'var(--warning)' : 'var(--text-tertiary)'}
                    aria-hidden="true"
                  />
                  Añadir a favoritos
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isFavorite}
                  aria-label="Añadir proyecto a favoritos"
                  className="toggle-switch"
                  onClick={() => setIsFavorite((v) => !v)}
                >
                  <span className="toggle-switch-thumb" />
                </button>
              </div>

              {!editingProject && (
                <div className="field" style={{ marginBottom: 0 }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <LayoutTemplate size={14} aria-hidden="true" /> Plantilla inicial
                  </label>
                  <div className="form-grid-2" style={{ gap: 8 }}>
                    {TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.key}
                        type="button"
                        aria-pressed={template === tpl.key}
                        onClick={() => {
                          setTemplate(tpl.key);
                          if (tpl.key !== 'blank') setViewLayout('board');
                        }}
                        style={{
                          textAlign: 'left',
                          padding: '10px 12px',
                          borderRadius: 7,
                          border:
                            template === tpl.key
                              ? '1.5px solid var(--accent)'
                              : '1px solid var(--border-subtle)',
                          background:
                            template === tpl.key ? 'var(--accent-soft)' : 'var(--bg-surface-muted)',
                        }}
                      >
                        <div style={{ fontWeight: 600, fontSize: 'var(--text-sm)' }}>
                          {tpl.title}
                        </div>
                        <div
                          style={{
                            fontSize: 'var(--text-sm)',
                            color: 'var(--text-secondary)',
                            marginTop: 2,
                          }}
                        >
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
              <button
                type="submit"
                id="btn-save-project"
                className="btn btn-primary"
                disabled={!name.trim()}
              >
                {editingProject ? 'Guardar cambios' : 'Crear proyecto'}
              </button>
            </div>
          </motion.form>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
