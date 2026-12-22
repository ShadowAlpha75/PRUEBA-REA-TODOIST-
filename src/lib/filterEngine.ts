import type { Task, WorkspaceData } from '../types/models';
import { addDays, diffCalendarDays, getTodayStr, isOverdue } from './dateUtils';
import { parseSingleDateExpression, stripAccents } from './nlpParser';

export type FilterAST =
  | { type: 'and'; left: FilterAST; right: FilterAST }
  | { type: 'or'; left: FilterAST; right: FilterAST }
  | { type: 'not'; expr: FilterAST }
  | { type: 'term'; value: string };

export interface FilterValidationResult {
  valid: boolean;
  error?: string;
  segments: string[];
}

export interface FilterSegmentResult {
  querySegment: string;
  title: string;
  tasks: Task[];
}

interface LexToken {
  type: 'LPAREN' | 'RPAREN' | 'AND' | 'OR' | 'NOT' | 'TERM';
  value: string;
}

function norm(s: string): string {
  return stripAccents(s).toLowerCase().trim();
}

function splitTopLevelCommas(query: string): string[] {
  const segments: string[] = [];
  let current = '';
  let depth = 0;
  let escaped = false;

  for (let i = 0; i < query.length; i++) {
    const ch = query[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      current += ch;
      escaped = true;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) {
      if (current.trim()) segments.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) segments.push(current.trim());
  return segments;
}

function tokenizeSegment(segment: string): LexToken[] {
  const tokens: LexToken[] = [];
  let i = 0;

  const isSpecial = (c: string) => c === '&' || c === '|' || c === '!' || c === '(' || c === ')';

  while (i < segment.length) {
    const ch = segment[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i++;
      continue;
    }
    if (ch === '&') {
      tokens.push({ type: 'AND', value: '&' });
      i++;
      continue;
    }
    if (ch === '|') {
      tokens.push({ type: 'OR', value: '|' });
      i++;
      continue;
    }
    if (ch === '!') {
      tokens.push({ type: 'NOT', value: '!' });
      i++;
      continue;
    }

    let term = '';
    while (i < segment.length) {
      const c = segment[i];
      if (c === '\\' && i + 1 < segment.length) {
        term += segment[i + 1];
        i += 2;
        continue;
      }
      if (isSpecial(c)) break;
      term += c;
      i++;
    }
    const trimmed = term.trim();
    if (trimmed) {
      tokens.push({ type: 'TERM', value: trimmed });
    }
  }

  return tokens;
}

function parseAST(segment: string): FilterAST {
  const tokens = tokenizeSegment(segment);
  if (tokens.length === 0) {
    throw new Error('La consulta del filtro está vacía.');
  }
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseOr = (): FilterAST => {
    let left = parseAnd();
    while (peek()?.type === 'OR') {
      consume();
      const right = parseAnd();
      left = { type: 'or', left, right };
    }
    return left;
  };

  const parseAnd = (): FilterAST => {
    let left = parseNot();
    while (peek()?.type === 'AND') {
      consume();
      const right = parseNot();
      left = { type: 'and', left, right };
    }
    return left;
  };

  const parseNot = (): FilterAST => {
    if (peek()?.type === 'NOT') {
      consume();
      return { type: 'not', expr: parseNot() };
    }
    return parsePrimary();
  };

  const parsePrimary = (): FilterAST => {
    const tok = peek();
    if (!tok) {
      throw new Error('Consulta incompleta: falta un criterio después del operador.');
    }
    if (tok.type === 'LPAREN') {
      consume();
      const expr = parseOr();
      if (peek()?.type !== 'RPAREN') {
        throw new Error('Falta un paréntesis de cierre ")".');
      }
      consume();
      return expr;
    }
    if (tok.type === 'TERM') {
      consume();
      return { type: 'term', value: tok.value };
    }
    throw new Error(`Operador inesperado "${tok.value}".`);
  };

  const ast = parseOr();
  if (pos < tokens.length) {
    throw new Error(`Token inesperado "${tokens[pos].value}".`);
  }
  return ast;
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = norm(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

function getDescendantProjectIds(projectId: string, data: WorkspaceData): Set<string> {
  const ids = new Set<string>([projectId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const p of data.projects) {
      if (p.parentId && ids.has(p.parentId) && !ids.has(p.id)) {
        ids.add(p.id);
        changed = true;
      }
    }
  }
  return ids;
}

function matchTerm(rawTerm: string, task: Task, data: WorkspaceData, now: Date): boolean {
  const t = norm(rawTerm);
  const today = getTodayStr(now);

  // Todos
  if (t === 'ver todo' || t === 'todas' || t === 'all' || t === 'view all') return true;

  // Subtareas
  if (t === 'subtarea' || t === 'subtask') return task.parentId !== null;

  // Prioridad
  if (t === 'p1' || t === 'p2' || t === 'p3' || t === 'p4') {
    return task.priority === Number(t[1]);
  }
  if (t === 'sin prioridad' || t === 'no priority') return task.priority === 4;

  // Recurrencia
  if (t === 'recurrente' || t === 'recurring') return task.recurrence !== null;

  // Sin fecha / sin hora / sin plazo / sin etiquetas
  if (t === 'sin fecha' || t === 'no date' || t === 'no due date') return task.dueDate === null;
  if (t === 'sin hora' || t === 'no time') return task.dueTime === null;
  if (t === 'sin plazo' || t === 'no deadline') return task.deadline === null;
  if (t === 'sin etiquetas' || t === 'no labels') return task.labelIds.length === 0;

  // Vencidas
  if (t === 'vencida' || t === 'vencidas' || t === 'overdue' || t === 'over due' || t === 'od') {
    return !task.completed && isOverdue(task.dueDate, task.dueTime, now);
  }

  // Relativas rápidas
  if (t === 'hoy' || t === 'today') return task.dueDate === today;
  if (t === 'manana' || t === 'tomorrow') return task.dueDate === addDays(today, 1);
  if (t === 'ayer' || t === 'yesterday') return task.dueDate === addDays(today, -1);

  // "N días" / "próximos N días" / "next N days"
  const nDaysMatch = t.match(/^(?:proximos?\s+|next\s+)?(\d+)\s*(?:dias?|days?)$/);
  if (nDaysMatch) {
    if (!task.dueDate) return false;
    const n = Number(nDaysMatch[1]);
    const diff = diffCalendarDays(today, task.dueDate);
    return diff >= 0 && diff <= n;
  }

  // Búsqueda por texto
  const searchMatch = rawTerm.match(/^(?:buscar|search)\s*:\s*(.+)$/i);
  if (searchMatch) {
    const kw = norm(searchMatch[1]);
    return norm(task.title).includes(kw) || norm(task.description).includes(kw);
  }

  // Proyectos con subproyectos (##Nombre) o exactos (#Nombre)
  if (rawTerm.startsWith('##')) {
    const pattern = rawTerm.slice(2).trim();
    const rx = wildcardToRegex(pattern);
    const matchingRoots = data.projects.filter((p) => rx.test(norm(p.name)));
    for (const root of matchingRoots) {
      if (getDescendantProjectIds(root.id, data).has(task.projectId)) return true;
    }
    return false;
  }
  if (rawTerm.startsWith('#')) {
    const pattern = rawTerm.slice(1).trim();
    const rx = wildcardToRegex(pattern);
    const proj = data.projects.find((p) => p.id === task.projectId);
    return proj ? rx.test(norm(proj.name)) : false;
  }

  // Secciones (/Nombre)
  if (rawTerm.startsWith('/')) {
    const pattern = rawTerm.slice(1).trim();
    if (pattern === '*') return task.sectionId !== null;
    const sec = data.sections.find((s) => s.id === task.sectionId);
    if (!sec) return false;
    return wildcardToRegex(pattern).test(norm(sec.name));
  }

  // Etiquetas (@nombre)
  if (rawTerm.startsWith('@')) {
    const pattern = rawTerm.slice(1).trim();
    const rx = wildcardToRegex(pattern);
    return task.labelIds.some((id) => {
      const lbl = data.labels.find((l) => l.id === id);
      return lbl ? rx.test(norm(lbl.name)) : false;
    });
  }

  // Fechas: fecha:, date:, fecha antes de:, date before:, fecha despues de:, date after:
  const dateOpMatch = t.match(
    /^(fecha|date|plazo|deadline|creado|created)(\s+(?:antes\s+de|before|despues\s+de|after))?\s*:\s*(.+)$/
  );
  if (dateOpMatch) {
    const field = dateOpMatch[1];
    const opRaw = dateOpMatch[2]?.trim() || '';
    const expr = dateOpMatch[3].trim();
    const targetDate = parseSingleDateExpression(expr, now);
    if (!targetDate) return false;

    const fieldValue =
      field === 'plazo' || field === 'deadline'
        ? task.deadline
        : field === 'creado' || field === 'created'
          ? task.createdAt.slice(0, 10)
          : task.dueDate;

    if (!fieldValue) return false;
    if (opRaw.includes('antes') || opRaw.includes('before')) return fieldValue < targetDate;
    if (opRaw.includes('despues') || opRaw.includes('after')) return fieldValue > targetDate;
    return fieldValue === targetDate;
  }

  // Fecha directa (ej. "viernes", "28 feb", "2026-12-31")
  const directDate = parseSingleDateExpression(t, now);
  if (directDate) {
    const effective = task.dueDate ?? task.deadline;
    return effective === directDate;
  }

  // Fallback: coincidencia por texto
  return norm(task.title).includes(t) || norm(task.description).includes(t);
}

function evalAST(ast: FilterAST, task: Task, data: WorkspaceData, now: Date): boolean {
  switch (ast.type) {
    case 'and':
      return evalAST(ast.left, task, data, now) && evalAST(ast.right, task, data, now);
    case 'or':
      return evalAST(ast.left, task, data, now) || evalAST(ast.right, task, data, now);
    case 'not':
      return !evalAST(ast.expr, task, data, now);
    case 'term':
      return matchTerm(ast.value, task, data, now);
  }
}

export function validateFilterQuery(query: string): FilterValidationResult {
  const trimmed = query.trim();
  if (!trimmed) {
    return { valid: false, error: 'Escribe una consulta de filtro.', segments: [] };
  }
  const segments = splitTopLevelCommas(trimmed);
  if (segments.length === 0) {
    return { valid: false, error: 'La consulta no contiene criterios válidos.', segments: [] };
  }
  try {
    for (const seg of segments) {
      parseAST(seg);
    }
    return { valid: true, segments };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Sintaxis de filtro inválida.',
      segments,
    };
  }
}

export function formatSegmentTitle(seg: string): string {
  const t = norm(seg);
  if (t === 'p1') return 'Prioridad 1 — Urgente e importante';
  if (t === 'p2') return 'Prioridad 2 — Importante';
  if (t === 'p3') return 'Prioridad 3 — Media / Delegable';
  if (t === 'p4') return 'Prioridad 4 — Normal';
  return seg;
}

export function evaluateFilterQuery(
  query: string,
  data: WorkspaceData,
  now: Date = new Date(),
  includeCompleted = false
): FilterSegmentResult[] {
  const validation = validateFilterQuery(query);
  if (!validation.valid) return [];

  const candidateTasks = data.tasks.filter((task) => includeCompleted || !task.completed);

  return validation.segments.map((seg) => {
    const ast = parseAST(seg);
    const matching = candidateTasks.filter((task) => evalAST(ast, task, data, now));
    return {
      querySegment: seg,
      title: formatSegmentTitle(seg),
      tasks: matching,
    };
  });
}

/**
 * Asistente de filtros (equivalente a Filter Assist de Todoist):
 * traduce descripciones naturales en español a consultas válidas.
 */
export function assistFilterFromSpanish(
  description: string,
  data: WorkspaceData
): { query: string; explanation: string } {
  const d = norm(description);
  const clauses: string[] = [];

  if (d.includes('vencida') || d.includes('atrasada') || d.includes('retrasada')) {
    if (d.includes('hoy')) clauses.push('(hoy | vencidas)');
    else clauses.push('vencidas');
  } else if (d.includes('hoy')) {
    clauses.push('hoy');
  } else if (d.includes('manana')) {
    clauses.push('manana');
  } else if (d.includes('7 dias') || d.includes('semana')) {
    clauses.push('7 dias');
  } else if (d.includes('sin fecha') || d.includes('sin programar')) {
    clauses.push('sin fecha');
  }

  if (d.includes('sin hora')) clauses.push('sin hora');
  if (d.includes('recurrente') || d.includes('repetitiv')) clauses.push('recurrente');
  if (d.includes('sin subtarea') || d.includes('principales')) clauses.push('!subtarea');
  else if (d.includes('subtarea')) clauses.push('subtarea');

  const priorClauses: string[] = [];
  if (d.includes('p1') || d.includes('urgent') || d.includes('critic')) priorClauses.push('p1');
  if (d.includes('p2') || d.includes('alta') || d.includes('important')) priorClauses.push('p2');
  if (d.includes('p3') || d.includes('media')) priorClauses.push('p3');
  if (d.includes('p4') || d.includes('normal') || d.includes('baja')) priorClauses.push('p4');
  if (priorClauses.length === 1) clauses.push(priorClauses[0]);
  else if (priorClauses.length > 1) clauses.push(`(${priorClauses.join(' | ')})`);

  for (const proj of data.projects) {
    if (!proj.archived && d.includes(norm(proj.name))) {
      const escaped = proj.name.includes(' ') ? proj.name.replace(/ /g, '\\ ') : proj.name;
      clauses.push(d.includes('subproyecto') ? `##${escaped}` : `#${escaped}`);
      break;
    }
  }

  for (const lbl of data.labels) {
    if (d.includes(norm(lbl.name))) {
      clauses.push(`@${lbl.name}`);
    }
  }

  if (d.includes('eisenhower') || d.includes('por prioridad')) {
    return {
      query: 'p1, p2, p3, p4',
      explanation: 'Separará tus tareas en 4 listas según su prioridad (Matriz de Eisenhower).',
    };
  }

  if (clauses.length === 0) {
    const clean = description.trim();
    return {
      query: clean ? `buscar: ${clean}` : 'hoy | vencidas',
      explanation: clean
        ? `Busca tareas que contengan "${clean}" en su título o descripción.`
        : 'Muestra las tareas programadas para hoy y las vencidas.',
    };
  }

  const query = clauses.join(' & ');
  return {
    query,
    explanation: `Consulta generada combinando ${clauses.length} criterio(s) con el operador lógico &.`,
  };
}
