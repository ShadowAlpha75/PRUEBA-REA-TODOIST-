import React, { useRef, useState } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useFocusTrap } from '../useFocusTrap';
import { flushRaf } from '../../test/testUtils';

const StackedTrapsHarness: React.FC = () => {
  const [topOpen, setTopOpen] = useState(true);
  const bottomRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  useFocusTrap(bottomRef, true);
  useFocusTrap(topRef, topOpen);

  return (
    <div>
      <button id="outside-btn" type="button">
        Fuera
      </button>
      <div ref={bottomRef} id="bottom-dialog" role="dialog" aria-modal="true">
        <button id="bottom-1" type="button">
          Inferior 1
        </button>
        <button id="bottom-2" type="button">
          Inferior 2
        </button>
      </div>
      {topOpen && (
        <div ref={topRef} id="top-dialog" role="dialog" aria-modal="true">
          <button id="top-1" type="button">
            Superior 1
          </button>
          <button id="top-2" type="button" onClick={() => setTopOpen(false)}>
            Cerrar superior
          </button>
        </div>
      )}
    </div>
  );
};

describe('useFocusTrap (apilado)', () => {
  it('enruta Tab y Shift+Tab solo dentro del trap superior y restaura el inferior al cerrarse', async () => {
    const { container } = render(<StackedTrapsHarness />);
    await flushRaf();

    const top1 = container.querySelector<HTMLButtonElement>('#top-1')!;
    const top2 = container.querySelector<HTMLButtonElement>('#top-2')!;
    const bottom1 = container.querySelector<HTMLButtonElement>('#bottom-1')!;
    const bottom2 = container.querySelector<HTMLButtonElement>('#bottom-2')!;

    expect(document.activeElement).toBe(top1);

    top2.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(top1);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(top2);

    // Cerrar trap superior: devuelve el foco al elemento previo y reactiva el inferior
    fireEvent.click(top2);
    await flushRaf();

    bottom2.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(bottom1);
  });
});
