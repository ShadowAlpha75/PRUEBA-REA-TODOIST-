import { describe, expect, it } from 'vitest';
import { VelocityTracker, nearestSnapPoint, project, rubberband } from '../physics';

describe('physics', () => {
  it('proyecta el desplazamiento según la velocidad de suelta', () => {
    expect(project(0)).toBe(0);
    expect(project(500)).toBeGreaterThan(0);
    expect(project(-500)).toBeLessThan(0);
  });

  it('elige el punto de anclaje más cercano', () => {
    expect(nearestSnapPoint(40, [0, 320])).toBe(0);
    expect(nearestSnapPoint(210, [0, 320])).toBe(320);
    expect(nearestSnapPoint(100, [50, 110, 300])).toBe(110);
  });

  it('aplica resistencia elástica decreciente fuera de límites', () => {
    const small = rubberband(20, 200);
    const large = rubberband(200, 200);
    expect(small).toBeGreaterThan(0);
    expect(large).toBeGreaterThan(small);
    expect(large).toBeLessThan(200);
    expect(rubberband(-50, 200)).toBeLessThan(0);
  });

  it('estima la velocidad en px/s con VelocityTracker', () => {
    const tracker = new VelocityTracker();
    tracker.add(0, 0, 100);
    tracker.add(0, 100, 200);
    const { vx, vy } = tracker.getVelocity();
    expect(vx).toBe(0);
    expect(Math.round(vy)).toBe(1000);
  });
});
