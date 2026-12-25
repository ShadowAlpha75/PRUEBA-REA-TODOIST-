import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DurationPicker } from '../DurationPicker';

describe('DurationPicker', () => {
  it('reinicia el modo personalizado al cambiar entre tareas con duración custom, preset o null', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(<DurationPicker id="dur" value={25} onChange={onChange} />);

    const select = container.querySelector<HTMLSelectElement>('#dur')!;
    expect(select.value).toBe('custom');
    expect(container.querySelector('input[type="number"]')).not.toBeNull();

    rerender(<DurationPicker id="dur" value={30} onChange={onChange} />);
    expect(select.value).toBe('30');
    expect(container.querySelector('input[type="number"]')).toBeNull();

    rerender(<DurationPicker id="dur" value={null} onChange={onChange} />);
    expect(select.value).toBe('');
    expect(container.querySelector('input[type="number"]')).toBeNull();

    fireEvent.change(select, { target: { value: 'custom' } });
    const customInput = container.querySelector<HTMLInputElement>('input[type="number"]')!;
    fireEvent.change(customInput, { target: { value: '999' } });
    fireEvent.keyDown(customInput, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith(720);
  });
});
