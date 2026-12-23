import React from 'react';
import type { RecurrenceFrequency, RecurrenceRule } from '../types/models';
import { WEEKDAYS_LONG_ES } from '../lib/dateUtils';

interface RecurrencePickerProps {
  value: RecurrenceRule | null;
  onChange: (rule: RecurrenceRule | null) => void;
  id?: string;
}

function buildLabel(frequency: RecurrenceFrequency, interval: number, weekday?: number): string {
  const n = Math.max(1, interval);
  if (frequency === 'daily') return n === 1 ? 'Cada día' : `Cada ${n} días`;
  if (frequency === 'workdays') return 'Días laborables';
  if (frequency === 'weekends') return 'Fines de semana';
  if (frequency === 'weekly') {
    if (weekday !== undefined && n === 1) {
      return `Cada ${WEEKDAYS_LONG_ES[weekday]}`;
    }
    return n === 1 ? 'Cada semana' : `Cada ${n} semanas`;
  }
  return n === 1 ? 'Cada mes' : `Cada ${n} meses`;
}

export const RecurrencePicker: React.FC<RecurrencePickerProps> = ({ value, onChange, id }) => {
  const currentFreq = value?.frequency ?? '';
  const interval = value?.interval ?? 1;
  const weekday = value?.weekday;

  const handleFreqChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const raw = e.target.value as '' | RecurrenceFrequency;
    if (!raw) {
      onChange(null);
      return;
    }
    const nextInterval = raw === 'workdays' || raw === 'weekends' ? 1 : interval;
    const nextWeekday = raw === 'weekly' ? weekday : undefined;
    onChange({
      frequency: raw,
      interval: nextInterval,
      weekday: nextWeekday,
      label: buildLabel(raw, nextInterval, nextWeekday),
    });
  };

  const handleIntervalChange = (next: number) => {
    if (!value) return;
    const safe = Math.max(1, Math.min(365, Math.round(next) || 1));
    onChange({
      ...value,
      interval: safe,
      weekday: safe > 1 ? undefined : value.weekday,
      label: buildLabel(value.frequency, safe, safe > 1 ? undefined : value.weekday),
    });
  };

  const handleWeekdayChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    if (!value) return;
    const raw = e.target.value;
    const wd = raw === '' ? undefined : Number(raw);
    onChange({
      ...value,
      interval: 1,
      weekday: wd,
      label: buildLabel('weekly', 1, wd),
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <select
        id={id}
        className="select"
        aria-label="Recurrencia"
        value={currentFreq}
        onChange={handleFreqChange}
      >
        <option value="">Sin repetición</option>
        <option value="daily">Diaria</option>
        <option value="workdays">Días laborables (L a V)</option>
        <option value="weekends">Fines de semana (S y D)</option>
        <option value="weekly">Semanal</option>
        <option value="monthly">Mensual</option>
      </select>

      {value && value.frequency !== 'workdays' && value.frequency !== 'weekends' && (
        <div className="form-grid-2" style={{ gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-secondary)' }}>Cada</span>
            <input
              type="number"
              min={1}
              max={365}
              className="input"
              aria-label="Intervalo de repetición"
              value={interval}
              onChange={(e) => handleIntervalChange(Number(e.target.value))}
            />
          </div>
          {value.frequency === 'weekly' && (
            <select
              className="select"
              aria-label="Día de la semana"
              value={weekday === undefined ? '' : String(weekday)}
              onChange={handleWeekdayChange}
            >
              <option value="">Mismo día</option>
              {WEEKDAYS_LONG_ES.map((day, idx) => (
                <option key={day} value={String(idx)}>
                  {day.charAt(0).toUpperCase() + day.slice(1)}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  );
};
