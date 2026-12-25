import type { Task, WorkspaceData } from '../types/models';
import { addDays, diffCalendarDays, getTodayStr, isOverdue, toLocalDateFromIso } from './dateUtils';
import { parseSingleDateExpression, stripAccents } from './nlpParser';
import { getDescendantProjectIds } from './projectUtils';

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

/**
 * Comparador glob iterativo con dos punteros (O(n*m) peor caso, sin regex ni ReDoS).
 */
export function matchGlob(rawPattern: string, rawText: string): boolean {
  const pat = norm(rawPattern).replace(/\*+/g, '*');
  const text = norm(rawText);
  let p = 0;
  let t = 0;
  let starIdx = -1;
  let matchIdx = 0;

  while (t < text.length) {
    if (p < pat.length && pat[p] === text[t]) {
      p++;
      t++;
    } else if (p < pat.length && pat[p] === '*') {
      starIdx = p;
      matchIdx = t;
      p++;
    } else if (starIdx !== -1) {
      p = starIdx + 1;
      matchIdx++;
      t = matchIdx;
    } else {
      return false;
    }
  }
  while (p < pat.length && pat[p] === '*') {
    p++;
  }
  return p === pat.length;
}

interface FilterEvalContext {
  data: WorkspaceData;
  now: Date;
  today: string;
  projectsById: Map<string, WorkspaceData['projects'][number]>;
  sectionsById: Map<string, WorkspaceData['sections'][number]>;
  labelsById: Map<string, WorkspaceData['labels'][number]>;
  deepProjectCache: Map<string, Set<string>>;
  exactProjectCache: Map<string, Set<string>>;
  sectionCache: Map<string, Set<string>>;
  labelCache: Map<string, Set<string>>;
}

function createFilterEvalContext(data: WorkspaceData, now: Date): FilterEvalContext {
  return {
    data,
    now,
    today: getTodayStr(now),
    projectsById: new Map(data.projects.map((p) => [p.id, p])),
    sectionsById: new Map(data.sections.map((s) => [s.id, s])),
    labelsById: new Map(data.labels.map((l) => [l.id, l])),
    deepProjectCache: new Map(),
    exactProjectCache: new Map(),
    sectionCache: new Map(),
    labelCache: new Map(),
  };
}

function getDeepProjectIds(pattern: string, ctx: FilterEvalContext): Set<string> {
  const key = norm(pattern);
  const cached = ctx.deepProjectCache.get(key);
  if (cached) return cached;
  const out = new Set<string>();
  for (const root of ctx.data.projects) {
    if (matchGlob(pattern, root.name)) {
      getDescendantProjectIds(root.id, ctx.data.projects).forEach((id) => out.add(id));
    }
  }
  ctx.deepProjectCache.set(key, out);
  return out;
}

function getExactProjectIds(pattern: string, ctx: FilterEvalContext): Set<string> {
  const key = norm(pattern);
  const cached = ctx.exactProjectCache.get(key);
  if (cached) return cached;
  const out = new Set<string>();
  for (const p of ctx.data.projects) {
    if (matchGlob(pattern, p.name)) out.add(p.id);
  }
  ctx.exactProjectCache.set(key, out);
  return out;
}

function getMatchingSectionIds(pattern: string, ctx: FilterEvalContext): Set<string> {
  const key = norm(pattern);
  const cached = ctx.sectionCache.get(key);
  if (cached) return cached;
  const out = new Set<string>();
  for (const s of ctx.data.sections) {
    if (matchGlob(pattern, s.name)) out.add(s.id);
  }
  ctx.sectionCache.set(key, out);
  return out;
}

function getMatchingLabelIds(pattern: string, ctx: FilterEvalContext): Set<string> {
  const key = norm(pattern);
  const cached = ctx.labelCache.get(key);
  if (cached) return cached;
  const out = new Set<string>();
  for (const l of ctx.data.labels) {
    if (matchGlob(pattern, l.name)) out.add(l.id);
  }
  ctx.labelCache.set(key, out);
  return out;
}

function matchTerm(rawTerm: string, task: Task, ctx: FilterEvalContext): boolean {
  const t = norm(rawTerm);
  const { today, now } = ctx;

  if (t === 'ver todo' || t === 'todas' || t === 'all' || t === 'view all') return true;
  if (t === 'subtarea' || t === 'subtask') return task.parentId !== null;

  if (t === 'p1' || t === 'p2' || t === 'p3' || t === 'p4') {
    return task.priority === Number(t[1]);
  }
  if (t === 'sin prioridad' || t === 'no priority') return task.priority === 4;

  if (t === 'recurrente' || t === 'recurring') return task.recurrence !== null;

  if (t === 'sin fecha' || t === 'no date' || t === 'no due date') return task.dueDate === null;
  if (t === 'sin hora' || t === 'no time') return task.dueTime === null;
  if (t === 'sin plazo' || t === 'no deadline') return task.deadline === null;
  if (t === 'sin etiquetas' || t === 'no labels') return task.labelIds.length === 0;

  if (t === 'vencida' || t === 'vencidas' || t === 'overdue' || t === 'over due' || t === 'od') {
    return !task.completed && isOverdue(task.dueDate, task.dueTime, now);
  }

  if (t === 'hoy' || t === 'today') return task.dueDate === today;
  if (t === 'manana' || t === 'tomorrow') return task.dueDate === addDays(today, 1);
  if (t === 'ayer' || t === 'yesterday') return task.dueDate === addDays(today, -1);

  const nDaysMatch = t.match(/^(?:proximos?\s+|next\s+)?(\d+)\s*(?:dias?|days?)$/);
  if (nDaysMatch) {
    if (!task.dueDate) return false;
    const n = Number(nDaysMatch[1]);
    const diff = diffCalendarDays(today, task.dueDate);
    return diff >= 0 && diff <= n;
  }

  const searchMatch = rawTerm.match(/^(?:buscar|search)\s*:\s*(.+)$/i);
  if (searchMatch) {
    const kw = norm(searchMatch[1]);
    return (
      norm(task.title).includes(kw) ||
      norm(task.description).includes(kw) ||
      task.comments.some((c) => norm(c.text).includes(kw))
    );
  }

  if (rawTerm.startsWith('##')) {
    const pattern = rawTerm.slice(2).trim();
    return getDeepProjectIds(pattern, ctx).has(task.projectId);
  }
  if (rawTerm.startsWith('#')) {
    const pattern = rawTerm.slice(1).trim();
    return getExactProjectIds(pattern, ctx).has(task.projectId);
  }

  if (rawTerm.startsWith('/')) {
    const pattern = rawTerm.slice(1).trim();
    if (pattern === '*') return task.sectionId !== null;
    if (!task.sectionId) return false;
    return getMatchingSectionIds(pattern, ctx).has(task.sectionId);
  }

  if (rawTerm.startsWith('@')) {
    const pattern = rawTerm.slice(1).trim();
    const matchedLabelIds = getMatchingLabelIds(pattern, ctx);
    return task.labelIds.some((id) => matchedLabelIds.has(id));
  }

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
          ? toLocalDateFromIso(task.createdAt)
          : task.dueDate;

    if (!fieldValue) return false;
    if (opRaw.includes('antes') || opRaw.includes('before')) return fieldValue < targetDate;
    if (opRaw.includes('despues') || opRaw.includes('after')) return fieldValue > targetDate;
    return fieldValue === targetDate;
  }

  const directDate = parseSingleDateExpression(t, now);
  if (directDate) {
    const effective = task.dueDate ?? task.deadline;
    return effective === directDate;
  }

  return norm(task.title).includes(t) || norm(task.description).includes(t);
}

function evalAST(ast: FilterAST, task: Task, ctx: FilterEvalContext): boolean {
  switch (ast.type) {
    case 'and':
      return evalAST(ast.left, task, ctx) && evalAST(ast.right, task, ctx);
    case 'or':
      return evalAST(ast.left, task, ctx) || evalAST(ast.right, task, ctx);
    case 'not':
      return !evalAST(ast.expr, task, ctx);
    case 'term':
      return matchTerm(ast.value, task, ctx);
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
  if (t === 'p1') return 'Prioridad 1: Urgente e importante';
  if (t === 'p2') return 'Prioridad 2: Importante';
  if (t === 'p3') return 'Prioridad 3: Media o delegable';
  if (t === 'p4') return 'Prioridad 4: Normal';
  return seg;
}

/**
 * Evalúa una consulta de filtro en una sola pasada de parseo AST,
 * evitando duplicar subtareas cuando su tarea padre ya está incluida en el mismo segmento.
 */
export function evaluateFilterQuery(
  query: string,
  data: WorkspaceData,
  now: Date = new Date(),
  includeCompleted = false
): FilterSegmentResult[] {
  const trimmed = query.trim();
  if (!trimmed) return [];
  const rawSegments = splitTopLevelCommas(trimmed);
  if (rawSegments.length === 0) return [];

  const parsedSegments: Array<{ seg: string; ast: FilterAST }> = [];
  try {
    for (const seg of rawSegments) {
      parsedSegments.push({ seg, ast: parseAST(seg) });
    }
  } catch {
    return [];
  }

  const ctx = createFilterEvalContext(data, now);
  const activeProjectIds = new Set(data.projects.filter((p) => !p.archived).map((p) => p.id));
  const candidateTasks = data.tasks.filter(
    (task) => activeProjectIds.has(task.projectId) && (includeCompleted || !task.completed)
  );

  return parsedSegments.map(({ seg, ast }) => {
    const matched = candidateTasks.filter((task) => evalAST(ast, task, ctx));
    const matchedIds = new Set(matched.map((t) => t.id));
    const deduped = matched.filter((t) => !t.parentId || !matchedIds.has(t.parentId));
    return {
      querySegment: seg,
      title: formatSegmentTitle(seg),
      tasks: deduped,
    };
  });
}

function escapeFilterEntityName(name: string): string {
  return name.replace(/([\\&|!(),\s])/g, '\\$1');
}

function containsWholePhrase(haystack: string, needle: string): boolean {
  if (!needle) return false;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) return false;
    const before = idx === 0 ? ' ' : haystack[idx - 1];
    const after =
      idx + needle.length >= haystack.length ? ' ' : haystack[idx + needle.length];
    if (/[^\p{L}\p{N}_]/u.test(before) && /[^\p{L}\p{N}_]/u.test(after)) {
      return true;
    }
    from = idx + 1;
  }
  return false;
}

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

  const sortedProjects = [...data.projects]
    .filter((p) => !p.archived)
    .sort((a, b) => b.name.length - a.name.length);
  for (const proj of sortedProjects) {
    if (containsWholePhrase(d, norm(proj.name))) {
      const escaped = escapeFilterEntityName(proj.name);
      clauses.push(d.includes('subproyecto') ? `##${escaped}` : `#${escaped}`);
      break;
    }
  }

  const sortedLabels = [...data.labels].sort((a, b) => b.name.length - a.name.length);
  for (const lbl of sortedLabels) {
    if (containsWholePhrase(d, norm(lbl.name))) {
      clauses.push(`@${escapeFilterEntityName(lbl.name)}`);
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
        ? `Busca tareas que contengan "${clean}" en su título, descripción o comentarios.`
        : 'Muestra las tareas programadas para hoy y las vencidas.',
    };
  }

  const query = clauses.join(' & ');
  return {
    query,
    explanation: `Consulta generada combinando ${clauses.length} criterio(s) con el operador lógico &.`,
  };
}
