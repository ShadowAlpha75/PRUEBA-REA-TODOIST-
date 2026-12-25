import type { Label, Priority, Project, RecurrenceRule, Section } from '../types/models';
import {
  addDays,
  addMonths,
  buildValidDateStr,
  getDayOfWeek,
  getTodayStr,
  pad2,
  toDateStr,
} from './dateUtils';

export type ParsedTokenKind =
  | 'date'
  | 'time'
  | 'duration'
  | 'recurrence'
  | 'deadline'
  | 'priority'
  | 'project'
  | 'section'
  | 'label';

export interface ParsedToken {
  id: string;
  kind: ParsedTokenKind;
  raw: string;
  displayLabel: string;
  start: number;
  end: number;
}

export interface QuickAddContext {
  projects: Project[];
  sections: Section[];
  labels: Label[];
  now?: Date;
}

export interface ParsedQuickAdd {
  cleanTitle: string;
  dueDate: string | null;
  dueTime: string | null;
  durationMinutes: number | null;
  recurrence: RecurrenceRule | null;
  deadline: string | null;
  priority: Priority | null;
  projectId: string | null;
  sectionId: string | null;
  labelIds: string[];
  newLabelNames: string[];
  tokens: ParsedToken[];
}

const MONTH_MAP: Record<string, number> = {
  ene: 0, enero: 0, jan: 0, january: 0,
  feb: 1, febrero: 1, february: 1,
  mar: 2, marzo: 2, march: 2,
  abr: 3, abril: 3, apr: 3, april: 3,
  may: 4, mayo: 4,
  jun: 5, junio: 5, june: 5,
  jul: 6, julio: 6, july: 6,
  ago: 7, agosto: 7, aug: 7, august: 7,
  sep: 8, sept: 8, september: 8, septiembre: 8, set: 8, setiembre: 8,
  oct: 9, octubre: 9, october: 9,
  nov: 10, noviembre: 10, november: 10,
  dic: 11, diciembre: 11, dec: 11, december: 11,
};

const WEEKDAY_MAP: Record<string, number> = {
  domingo: 0, dom: 0, sunday: 0, sun: 0,
  lunes: 1, lun: 1, monday: 1, mon: 1,
  martes: 2, mar: 2, tuesday: 2, tue: 2,
  miercoles: 3, mie: 3, wednesday: 3, wed: 3,
  jueves: 4, jue: 4, thursday: 4, thu: 4,
  viernes: 5, vie: 5, friday: 5, fri: 5,
  sabado: 6, sab: 6, saturday: 6, sat: 6,
};

const WEEKDAY_NAMES_ES = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];

export function stripAccents(str: string): string {
  return str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function normalizeToken(str: string): string {
  return stripAccents(str).toLowerCase().trim();
}

function rangesOverlap(aStart: number, aEnd: number, used: [number, number][]): boolean {
  return used.some(([uStart, uEnd]) => aStart < uEnd && aEnd > uStart);
}

function resolveWeekday(targetDay: number, now: Date, isNext: boolean): string {
  const todayStr = getTodayStr(now);
  const currentDay = now.getDay();
  const curMon = currentDay === 0 ? 7 : currentDay;
  const tgtMon = targetDay === 0 ? 7 : targetDay;
  let diff = (tgtMon - curMon + 7) % 7;
  if (diff === 0) diff = 7;
  else if (isNext && tgtMon > curMon) {
    diff += 7;
  }
  return addDays(todayStr, diff);
}

export function parseSingleDateExpression(expr: string, now: Date = new Date()): string | null {
  const clean = normalizeToken(expr);
  const today = getTodayStr(now);

  if (clean === 'hoy' || clean === 'today' || clean === 'tod') return today;
  if (clean === 'manana' || clean === 'tomorrow' || clean === 'tom') return addDays(today, 1);
  if (clean === 'pasado manana') return addDays(today, 2);
  if (clean === 'ayer' || clean === 'yesterday') return addDays(today, -1);

  if (clean === 'proxima semana' || clean === 'next week') {
    const cur = now.getDay();
    const daysToNextMon = cur === 0 ? 1 : 8 - cur;
    return addDays(today, daysToNextMon);
  }
  if (clean === 'proximo mes' || clean === 'next month') {
    return addMonths(today, 1);
  }
  if (clean === 'este fin de semana' || clean === 'fin de semana' || clean === 'this weekend') {
    const cur = now.getDay();
    const diff = cur === 6 ? 0 : (6 - cur + 7) % 7;
    return addDays(today, diff);
  }
  if (clean === 'fin de mes' || clean === 'end of month') {
    const d = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    return toDateStr(d);
  }

  const isoMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    return buildValidDateStr(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }

  const slashMatch = clean.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]) - 1;
    let year = slashMatch[3] ? Number(slashMatch[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    let valid = buildValidDateStr(year, month, day);
    if (!valid) return null;
    if (!slashMatch[3] && valid < today) {
      valid = buildValidDateStr(year + 1, month, day);
    }
    return valid;
  }

  const relMatch = clean.match(/^(?:en\s+|in\s+|\+)?(-?\d+)\s*(?:dias?|days?|d)$/);
  if (relMatch) return addDays(today, Number(relMatch[1]));

  const relWeekMatch = clean.match(/^(?:en\s+|in\s+|\+)?(-?\d+)\s*(?:semanas?|weeks?)$/);
  if (relWeekMatch) return addDays(today, Number(relWeekMatch[1]) * 7);

  const dmyMatch = clean.match(/^(\d{1,2})\s+(?:de\s+)?([a-z]+)(?:\s+(?:de\s+)?(\d{4}))?$/);
  if (dmyMatch && MONTH_MAP[dmyMatch[2]] !== undefined) {
    const day = Number(dmyMatch[1]);
    const month = MONTH_MAP[dmyMatch[2]];
    const year = dmyMatch[3] ? Number(dmyMatch[3]) : now.getFullYear();
    let valid = buildValidDateStr(year, month, day);
    if (!valid) return null;
    if (!dmyMatch[3] && valid < today) {
      valid = buildValidDateStr(year + 1, month, day);
    }
    return valid;
  }

  const mdyMatch = clean.match(/^([a-z]+)\s+(\d{1,2})(?:\s+(\d{4}))?$/);
  if (mdyMatch && MONTH_MAP[mdyMatch[1]] !== undefined) {
    const month = MONTH_MAP[mdyMatch[1]];
    const day = Number(mdyMatch[2]);
    const year = mdyMatch[3] ? Number(mdyMatch[3]) : now.getFullYear();
    let valid = buildValidDateStr(year, month, day);
    if (!valid) return null;
    if (!mdyMatch[3] && valid < today) {
      valid = buildValidDateStr(year + 1, month, day);
    }
    return valid;
  }

  const wdMatch = clean.match(/^(?:(proximo|next|el|este)\s+)?([a-z]+)$/);
  if (wdMatch && WEEKDAY_MAP[wdMatch[2]] !== undefined) {
    const isNext = wdMatch[1] === 'proximo' || wdMatch[1] === 'next';
    return resolveWeekday(WEEKDAY_MAP[wdMatch[2]], now, isNext);
  }

  return null;
}

export function computeNextRecurrenceDate(
  fromDateStr: string | null,
  rule: RecurrenceRule,
  now: Date = new Date()
): string {
  const today = getTodayStr(now);
  const base = fromDateStr && fromDateStr >= today ? fromDateStr : today;
  const interval = Math.max(1, Math.round(Number(rule.interval) || 1));

  switch (rule.frequency) {
    case 'daily':
      return addDays(base, interval);

    case 'workdays': {
      let next = addDays(base, 1);
      while (getDayOfWeek(next) === 0 || getDayOfWeek(next) === 6) {
        next = addDays(next, 1);
      }
      return next;
    }

    case 'weekends': {
      let next = addDays(base, 1);
      while (getDayOfWeek(next) !== 0 && getDayOfWeek(next) !== 6) {
        next = addDays(next, 1);
      }
      return next;
    }

    case 'weekly': {
      if (
        typeof rule.weekday === 'number' &&
        Number.isInteger(rule.weekday) &&
        rule.weekday >= 0 &&
        rule.weekday <= 6
      ) {
        const offset = (rule.weekday - getDayOfWeek(base) + 7) % 7 || 7;
        let next = addDays(base, offset);
        if (interval > 1) {
          next = addDays(next, (interval - 1) * 7);
        }
        return next;
      }
      return addDays(base, interval * 7);
    }

    case 'monthly': {
      const shifted = addMonths(base, interval);
      if (
        typeof rule.dayOfMonth === 'number' &&
        Number.isInteger(rule.dayOfMonth) &&
        rule.dayOfMonth >= 1 &&
        rule.dayOfMonth <= 31
      ) {
        const [y, m] = shifted.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        const anchoredDay = Math.min(rule.dayOfMonth, lastDay);
        return buildValidDateStr(y, m - 1, anchoredDay) ?? shifted;
      }
      return shifted;
    }
  }
}

export function formatTime24(hour: number, minute: number, meridiem?: string): string | null {
  let h = hour;
  const m = minute;
  if (m < 0 || m > 59) return null;
  if (meridiem) {
    const mer = meridiem.toLowerCase();
    if (h < 1 || h > 12) return null;
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  return `${pad2(h)}:${pad2(m)}`;
}

/**
 * Busca coincidencia greedy más larga contra nombres con espacios después de `#` o `/`.
 */
function matchGreedyNamedEntity<T extends { name: string }>(
  rawInput: string,
  symbol: '#' | '/',
  items: T[]
): Array<{ item: T; start: number; end: number; raw: string }> {
  const input = rawInput.normalize('NFC');
  const results: Array<{ item: T; start: number; end: number; raw: string }> = [];
  const normInput = stripAccents(input).toLowerCase();
  const sorted = [...items].sort((a, b) => b.name.length - a.name.length);

  for (let i = 0; i < input.length; i++) {
    if (input[i] !== symbol) continue;
    if (i > 0 && !/\s/.test(input[i - 1])) continue;

    // Primero probar coincidencia greedy directa con espacios reales (ej. "#Lanzamiento Q1")
    let matched = false;
    for (const item of sorted) {
      const target = normalizeToken(item.name);
      if (!target) continue;
      const slice = normInput.slice(i + 1, i + 1 + target.length);
      const afterIdx = i + 1 + target.length;
      const atBoundary = afterIdx >= input.length || /[\s,;.)]/.test(input[afterIdx]);
      if (slice === target && atBoundary) {
        results.push({
          item,
          start: i,
          end: afterIdx,
          raw: input.slice(i, afterIdx),
        });
        i = afterIdx - 1;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    // Luego probar sintaxis con backslash escapado (ej. "#Lanzamiento\ Q1")
    const rest = input.slice(i + 1);
    const escMatch = rest.match(/^((?:\\\s|[^\s])+)/);
    if (escMatch) {
      const rawToken = escMatch[1];
      const decoded = normalizeToken(rawToken.replace(/\\ /g, ' '));
      const found = sorted.find((it) => normalizeToken(it.name) === decoded);
      if (found) {
        results.push({
          item: found,
          start: i,
          end: i + 1 + rawToken.length,
          raw: input.slice(i, i + 1 + rawToken.length),
        });
        i += rawToken.length;
      }
    }
  }
  return results;
}

export function parseQuickAddInput(
  rawInput: string,
  context: QuickAddContext,
  escapedTokenIds: Set<string> = new Set()
): ParsedQuickAdd {
  const input = rawInput.normalize('NFC');
  const now = context.now ?? new Date();
  const today = getTodayStr(now);
  const usedRanges: [number, number][] = [];
  const tokens: ParsedToken[] = [];

  let dueDate: string | null = null;
  let dueTime: string | null = null;
  let durationMinutes: number | null = null;
  let recurrence: RecurrenceRule | null = null;
  let recurrenceDefaultDate: string | null = null;
  let deadline: string | null = null;
  let priority: Priority | null = null;
  let projectId: string | null = null;
  let sectionId: string | null = null;
  const labelIds: string[] = [];
  const newLabelNames: string[] = [];

  const registerToken = (
    kind: ParsedTokenKind,
    start: number,
    end: number,
    raw: string,
    displayLabel: string,
    onAccept: () => void
  ) => {
    if (rangesOverlap(start, end, usedRanges)) return false;
    const id = `${kind}:${start}:${raw.toLowerCase()}`;
    tokens.push({ id, kind, raw, displayLabel, start, end });
    if (!escapedTokenIds.has(id)) {
      usedRanges.push([start, end]);
      onAccept();
    }
    return true;
  };

  // 1. Plazos límite {28 feb} o {2026-12-31}
  const deadlineRegex = /\{([^}]+)\}/g;
  for (const m of input.matchAll(deadlineRegex)) {
    const start = m.index ?? 0;
    const raw = m[0];
    const parsed = parseSingleDateExpression(m[1], now);
    if (parsed) {
      registerToken('deadline', start, start + raw.length, raw, `Plazo: ${parsed}`, () => {
        deadline = parsed;
      });
    }
  }

  // 2. Prioridad p1-p4
  const priorityRegex = /(?:^|\s)(p[1-4])(?=\s|$)/gi;
  for (const m of input.matchAll(priorityRegex)) {
    const full = m[0];
    const raw = m[1];
    const start = (m.index ?? 0) + (full.length - raw.length);
    const level = Number(raw[1]) as Priority;
    registerToken('priority', start, start + raw.length, raw, `P${level}`, () => {
      priority = level;
    });
  }

  // 3. Proyecto #Nombre (greedy con espacios o backslash)
  const activeProjects = context.projects.filter((p) => !p.archived);
  for (const hit of matchGreedyNamedEntity(input, '#', activeProjects)) {
    registerToken('project', hit.start, hit.end, hit.raw, `#${hit.item.name}`, () => {
      projectId = hit.item.id;
    });
  }

  // 4. Sección /Nombre (greedy con espacios o backslash)
  const candidateSections = projectId
    ? context.sections.filter((s) => s.projectId === projectId)
    : context.sections;
  for (const hit of matchGreedyNamedEntity(input, '/', candidateSections)) {
    registerToken('section', hit.start, hit.end, hit.raw, `/${hit.item.name}`, () => {
      sectionId = hit.item.id;
      if (!projectId) projectId = hit.item.projectId;
    });
  }

  // 5. Etiquetas @nombre
  const labelRegex = /(?:^|\s)@((?:\\\s|[^\s])+)/g;
  for (const m of input.matchAll(labelRegex)) {
    const full = m[0];
    const tokenText = `@${m[1]}`;
    const start = (m.index ?? 0) + (full.length - tokenText.length);
    const labelName = m[1].replace(/\\ /g, ' ');
    const found = context.labels.find((l) => normalizeToken(l.name) === normalizeToken(labelName));
    registerToken(
      'label',
      start,
      start + tokenText.length,
      tokenText,
      `@${found ? found.name : labelName}`,
      () => {
        if (found) {
          if (!labelIds.includes(found.id)) labelIds.push(found.id);
        } else if (!newLabelNames.includes(labelName)) {
          newLabelNames.push(labelName);
        }
      }
    );
  }

  // 6. Duración: "durante 1h 30m", "durante 45 min", "for 2h", "[1h 30m]", "[45m]"
  const durationPatterns: RegExp[] = [
    /(?:^|\s)((?:durante|por|for)\s+(\d+)\s*(?:h|hr|hrs|horas?|hours?)(?:\s*(?:y\s+)?(\d+)\s*(?:m|min|mins|minutos?|minutes?))?)(?=\s|$)/gi,
    /(?:^|\s)((?:durante|por|for)\s+(\d+)\s*(?:m|min|mins|minutos?|minutes?))(?=\s|$)/gi,
    /(?:^|\s)(\[(\d+)\s*(?:h|hr|hrs|horas?)(?:\s*(\d+)\s*(?:m|min|mins)?)?\])(?=\s|$)/gi,
    /(?:^|\s)(\[(\d+)\s*(?:m|min|mins|minutos?)\])(?=\s|$)/gi,
  ];

  for (const m of input.matchAll(durationPatterns[0])) {
    const full = m[0];
    const raw = m[1];
    const start = (m.index ?? 0) + (full.length - raw.length);
    const mins = Number(m[2]) * 60 + Number(m[3] || 0);
    if (mins > 0 && mins <= 720) {
      registerToken('duration', start, start + raw.length, raw, `${mins}m`, () => {
        durationMinutes = mins;
      });
    }
  }
  for (const m of input.matchAll(durationPatterns[1])) {
    const full = m[0];
    const raw = m[1];
    const start = (m.index ?? 0) + (full.length - raw.length);
    const mins = Number(m[2]);
    if (mins > 0 && mins <= 720) {
      registerToken('duration', start, start + raw.length, raw, `${mins}m`, () => {
        durationMinutes = mins;
      });
    }
  }
  for (const m of input.matchAll(durationPatterns[2])) {
    const full = m[0];
    const raw = m[1];
    const start = (m.index ?? 0) + (full.length - raw.length);
    const mins = Number(m[2]) * 60 + Number(m[3] || 0);
    if (mins > 0 && mins <= 720) {
      registerToken('duration', start, start + raw.length, raw, `${mins}m`, () => {
        durationMinutes = mins;
      });
    }
  }
  for (const m of input.matchAll(durationPatterns[3])) {
    const full = m[0];
    const raw = m[1];
    const start = (m.index ?? 0) + (full.length - raw.length);
    const mins = Number(m[2]);
    if (mins > 0 && mins <= 720) {
      registerToken('duration', start, start + raw.length, raw, `${mins}m`, () => {
        durationMinutes = mins;
      });
    }
  }

  // 7. Recurrencias en español e inglés
  const normInput = stripAccents(input).toLowerCase();
  const recurrenceSpecs: {
    regex: RegExp;
    build: (m: RegExpMatchArray) => { rule: RecurrenceRule; nextDate: string } | null;
  }[] = [
    {
      regex: /(?:^|\s)((?:cada|every)\s+(?:dia\s+laboral|dia\s+habil|workday|weekday))(?=\s|$)/gi,
      build: () => {
        const rule: RecurrenceRule = { frequency: 'workdays', interval: 1, label: 'cada día laboral' };
        let nextDate = today;
        while (getDayOfWeek(nextDate) === 0 || getDayOfWeek(nextDate) === 6) {
          nextDate = addDays(nextDate, 1);
        }
        return { rule, nextDate };
      },
    },
    {
      regex: /(?:^|\s)((?:cada|every)\s+(?:fin\s+de\s+semana|weekend))(?=\s|$)/gi,
      build: () => {
        const rule: RecurrenceRule = { frequency: 'weekends', interval: 1, label: 'cada fin de semana' };
        let nextDate = today;
        while (getDayOfWeek(nextDate) !== 0 && getDayOfWeek(nextDate) !== 6) {
          nextDate = addDays(nextDate, 1);
        }
        return { rule, nextDate };
      },
    },
    {
      regex: /(?:^|\s)((?:cada|every)\s+(?:dia|day)|diario|daily)(?=\s|$)/gi,
      build: () => ({
        rule: { frequency: 'daily', interval: 1, label: 'cada día' },
        nextDate: today,
      }),
    },
    {
      regex: /(?:^|\s)((?:cada|every)\s+(\d+)\s+(?:dias?|days?))(?=\s|$)/gi,
      build: (m) => {
        const interval = Math.max(1, Number(m[2]));
        return {
          rule: { frequency: 'daily', interval, label: `cada ${interval} días` },
          nextDate: today,
        };
      },
    },
    {
      regex: /(?:^|\s)((?:cada|every)\s+(?:semana|week)|semanal|weekly)(?=\s|$)/gi,
      build: () => ({
        rule: { frequency: 'weekly', interval: 1, label: 'cada semana' },
        nextDate: today,
      }),
    },
    {
      regex: /(?:^|\s)((?:cada|every)\s+(?:mes|month)|mensual|monthly)(?=\s|$)/gi,
      build: () => ({
        rule: { frequency: 'monthly', interval: 1, label: 'cada mes' },
        nextDate: today,
      }),
    },
    {
      regex: /(?:^|\s)((?:cada|every)\s+(lunes|martes|miercoles|jueves|viernes|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday))(?=\s|$)/gi,
      build: (m) => {
        const wd = WEEKDAY_MAP[m[2].toLowerCase()];
        if (wd === undefined) return null;
        const label = `cada ${WEEKDAY_NAMES_ES[wd]}`;
        const cur = now.getDay();
        const diff = cur === wd ? 0 : (wd - cur + 7) % 7;
        return {
          rule: { frequency: 'weekly', interval: 1, weekday: wd, label },
          nextDate: addDays(today, diff),
        };
      },
    },
  ];

  for (const spec of recurrenceSpecs) {
    for (const m of normInput.matchAll(spec.regex)) {
      const full = m[0];
      const rawNorm = m[1];
      const start = (m.index ?? 0) + (full.length - rawNorm.length);
      const raw = input.slice(start, start + rawNorm.length);
      const res = spec.build(m);
      if (res) {
        registerToken('recurrence', start, start + raw.length, raw, res.rule.label, () => {
          recurrence = res.rule;
          if (!recurrenceDefaultDate) recurrenceDefaultDate = res.nextDate;
        });
      }
    }
  }

  // 8. Fechas únicas
  const dateSpecs: {
    regex: RegExp;
    resolve: (m: RegExpMatchArray) => string | null;
  }[] = [
    {
      regex: /(?:^|\s)(pasado\s+manana|proxima\s+semana|next\s+week|proximo\s+mes|next\s+month|este\s+fin\s+de\s+semana|this\s+weekend|fin\s+de\s+mes|end\s+of\s+month)(?=\s|$)/gi,
      resolve: (m) => parseSingleDateExpression(m[1], now),
    },
    {
      regex: /(?:^|\s)(en\s+\d+\s+(?:dias?|semanas?)|in\s+\d+\s+(?:days?|weeks?)|\+\d+\s*(?:dias?|days?|d))(?=\s|$)/gi,
      resolve: (m) => parseSingleDateExpression(m[1], now),
    },
    {
      regex: /(?:^|\s)((?:proximo|next|el|este)\s+(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday))(?=\s|$)/gi,
      resolve: (m) => parseSingleDateExpression(m[1], now),
    },
    {
      regex: /(?:^|\s)(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)(?=\s|$)/gi,
      resolve: (m) => parseSingleDateExpression(m[1], now),
    },
    {
      regex: /(?:^|\s)(\d{1,2}\s+(?:de\s+)?(?:ene|enero|feb|febrero|mar|marzo|abr|abril|may|mayo|jun|junio|jul|julio|ago|agosto|sep|sept|september|septiembre|set|setiembre|oct|octubre|nov|noviembre|dic|diciembre|jan|january|february|march|apr|april|june|july|aug|august|october|november|dec|december))(?=\s|$)/gi,
      resolve: (m) => parseSingleDateExpression(m[1], now),
    },
    {
      regex: /(?:^|\s)(hoy|today|tod|manana|tomorrow|tom|lunes|martes|miercoles|jueves|viernes|sabado|domingo|monday|tuesday|wednesday|thursday|friday|saturday|sunday)(?=\s|$)/gi,
      resolve: (m) => parseSingleDateExpression(m[1], now),
    },
  ];

  for (const spec of dateSpecs) {
    for (const m of normInput.matchAll(spec.regex)) {
      const full = m[0];
      const rawNorm = m[1];
      const start = (m.index ?? 0) + (full.length - rawNorm.length);
      const raw = input.slice(start, start + rawNorm.length);
      const resolved = spec.resolve(m);
      if (resolved) {
        registerToken('date', start, start + raw.length, raw, resolved, () => {
          dueDate = resolved;
        });
      }
    }
  }

  if (!dueDate && recurrenceDefaultDate) {
    dueDate = recurrenceDefaultDate;
  }

  // 9. Horas ligadas a "de la mañana/tarde/noche" (ej. "a las 3 de la tarde" -> 15:00)
  const spanishPeriodHourRegex =
    /(?:^|\s)((?:a\s+las?\s+)(\d{1,2})(?::(\d{2}))?\s+de\s+la\s+(manana|tarde|noche|madrugada))(?=\s|$)/gi;
  for (const m of normInput.matchAll(spanishPeriodHourRegex)) {
    const full = m[0];
    const rawNorm = m[1];
    const start = (m.index ?? 0) + (full.length - rawNorm.length);
    const raw = input.slice(start, start + rawNorm.length);
    let hour = Number(m[2]);
    const min = Number(m[3] || 0);
    const period = m[4].toLowerCase();
    if (period === 'noche' && hour === 12) {
      hour = 0;
    } else if (period === 'tarde' || period === 'noche') {
      if (hour >= 1 && hour < 12) hour += 12;
    } else if (period === 'madrugada' && hour === 12) {
      hour = 0;
    }
    const formatted = formatTime24(hour, min);
    if (formatted) {
      registerToken('time', start, start + raw.length, raw, formatted, () => {
        dueTime = formatted;
      });
    }
  }

  // 10. Horas explícitas: "a las 16:00", "at 9:30", "16:00", "9am", "6 pm"
  const explicitTimeRegex =
    /(?:^|\s)((?:a\s+las?\s+|at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)(?=\s|$)/gi;
  for (const m of normInput.matchAll(explicitTimeRegex)) {
    const full = m[0];
    const rawNorm = m[1];
    const hasPrefix = /^(?:a\s+las?|at)\s+/i.test(rawNorm);
    const hasColon = m[3] !== undefined;
    const hasMeridiem = m[4] !== undefined;
    if (!hasPrefix && !hasColon && !hasMeridiem) continue;

    const start = (m.index ?? 0) + (full.length - rawNorm.length);
    const raw = input.slice(start, start + rawNorm.length);
    const formatted = formatTime24(Number(m[2]), Number(m[3] || 0), m[4]);
    if (formatted) {
      registerToken('time', start, start + raw.length, raw, formatted, () => {
        dueTime = formatted;
      });
    }
  }

  // 11. Franjas sueltas ("por la mañana" -> 09:00, "por la tarde" -> 16:00, "por la noche" -> 20:00)
  const periodRegex =
    /(?:^|\s)((?:por\s+la|in\s+the)\s+(manana|tarde|noche|morning|afternoon|evening))(?=\s|$)/gi;
  for (const m of normInput.matchAll(periodRegex)) {
    const full = m[0];
    const rawNorm = m[1];
    const start = (m.index ?? 0) + (full.length - rawNorm.length);
    const raw = input.slice(start, start + rawNorm.length);
    const period = m[2].toLowerCase();
    const t =
      period === 'manana' || period === 'morning'
        ? '09:00'
        : period === 'tarde'
          ? '16:00'
          : period === 'afternoon'
            ? '15:00'
            : '20:00';
    registerToken('time', start, start + raw.length, raw, t, () => {
      dueTime = t;
    });
  }

  // Reconstruir título limpio eliminando los rangos aceptados
  const sortedRanges = [...usedRanges].sort((a, b) => a[0] - b[0]);
  let cleanTitle = '';
  let cursor = 0;
  for (const [rStart, rEnd] of sortedRanges) {
    if (rStart > cursor) {
      cleanTitle += input.slice(cursor, rStart);
    }
    cursor = Math.max(cursor, rEnd);
  }
  cleanTitle += input.slice(cursor);
  cleanTitle = cleanTitle.replace(/\s+/g, ' ').trim();

  tokens.sort((a, b) => a.start - b.start);

  if (dueTime && !dueDate && !recurrence) {
    const [hh, mm] = (dueTime as string).split(':').map(Number);
    const nowMins = now.getHours() * 60 + now.getMinutes();
    dueDate = hh * 60 + mm < nowMins ? addDays(today, 1) : today;
  }

  return {
    cleanTitle,
    dueDate,
    dueTime,
    durationMinutes,
    recurrence,
    deadline,
    priority,
    projectId,
    sectionId,
    labelIds,
    newLabelNames,
    tokens,
  };
}
