import React, { useEffect, useState } from 'react';
import { formatDuration } from '../lib/dateUtils';

const PRESET_MINUTES = [15, 30, 45, 60, 90, 120, 180];

interface DurationPickerProps {
  value: number | null;
  onChange: (minutes: number | null) => void;
  id?: string;
}

export const DurationPicker: React.FC<DurationPickerProps> = ({ value, onChange, id }) => {
  const isCustom = value !== null && !PRESET_MINUTES.includes(value);
  const [customMode, setCustomMode] = useState(isCustom);
  const [customText, setCustomText] = useState(value !== null ? String(value) : '');

  useEffect(() => {
    const nextIsCustom = value !== null && !PRESET_MINUTES.includes(value);
    setCustomMode(nextIsCustom);
    setCustomText(value !== null ? String(value) : '');
  }, [value]);

  const selectValue = customMode || isCustom ? 'custom' : value === null ? '' : String(value);

  const handleSelectChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const raw = e.target.value;
    if (raw === '') {
      setCustomMode(false);
      onChange(null);
      return;
    }
    if (raw === 'custom') {
      setCustomMode(true);
      setCustomText(value !== null ? String(value) : '20');
      return;
    }
    setCustomMode(false);
    onChange(Number(raw));
  };

  const applyCustom = () => {
    const num = Math.round(Number(customText));
    if (!Number.isFinite(num) || num <= 0) {
      onChange(null);
      setCustomMode(false);
      return;
    }
    onChange(Math.min(720, num));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <select
        id={id}
        className="select"
        aria-label="Duración"
        value={selectValue}
        onChange={handleSelectChange}
      >
        <option value="">Sin duración</option>
        {PRESET_MINUTES.map((m) => (
          <option key={m} value={String(m)}>
            {formatDuration(m)}
          </option>
        ))}
        <option value="custom">
          {value !== null && !PRESET_MINUTES.includes(value)
            ? `Personalizada (${formatDuration(value)})`
            : 'Personalizada...'}
        </option>
      </select>
      {(customMode || isCustom) && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <input
            type="number"
            min={5}
            max={720}
            step={5}
            className="input"
            aria-label="Minutos personalizados"
            placeholder="Ej. 25"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyCustom();
              }
            }}
          />
          <button type="button" className="btn btn-secondary btn-sm" onClick={applyCustom}>
            Aplicar
          </button>
        </div>
      )}
    </div>
  );
};
