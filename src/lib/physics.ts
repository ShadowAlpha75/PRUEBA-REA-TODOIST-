/**
 * Constantes y helpers físicos inspirados en Designing Fluid Interfaces (apple-design).
 */

export const SPRING_UI = {
  type: 'spring' as const,
  bounce: 0,
  duration: 0.35,
};

export const SPRING_GESTURE = {
  type: 'spring' as const,
  bounce: 0.2,
  duration: 0.35,
};

export const SPRING_SHEET = {
  type: 'spring' as const,
  bounce: 0.15,
  duration: 0.3,
};

/**
 * Proyección exponencial del desplazamiento final según la velocidad de suelta (px/s).
 */
export function project(initialVelocity: number, decelerationRate = 0.998): number {
  return ((initialVelocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Devuelve el punto de anclaje más cercano al destino proyectado.
 */
export function nearestSnapPoint(projected: number, snapPoints: number[]): number {
  if (snapPoints.length === 0) return projected;
  let best = snapPoints[0];
  let bestDist = Math.abs(projected - best);
  for (let i = 1; i < snapPoints.length; i++) {
    const dist = Math.abs(projected - snapPoints[i]);
    if (dist < bestDist) {
      best = snapPoints[i];
      bestDist = dist;
    }
  }
  return best;
}

/**
 * Resistencia elástica progresiva fuera de límites.
 */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  if (dimension <= 0) return 0;
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

export interface PointerSample {
  x: number;
  y: number;
  t: number;
}

/**
 * Rastreador de ventana deslizante para calcular la velocidad real en px/s al soltar un gesto.
 */
export class VelocityTracker {
  private samples: PointerSample[] = [];
  private maxAgeMs = 120;

  reset(): void {
    this.samples = [];
  }

  add(x: number, y: number, t: number = performance.now()): void {
    this.samples.push({ x, y, t });
    const cutoff = t - this.maxAgeMs;
    while (this.samples.length > 2 && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
  }

  getVelocity(): { vx: number; vy: number } {
    if (this.samples.length < 2) return { vx: 0, vy: 0 };
    const first = this.samples[0];
    const last = this.samples[this.samples.length - 1];
    const dt = last.t - first.t;
    if (dt <= 0) return { vx: 0, vy: 0 };
    return {
      vx: ((last.x - first.x) / dt) * 1000,
      vy: ((last.y - first.y) / dt) * 1000,
    };
  }
}

let audioCtx: AudioContext | null = null;

/**
 * Micro-feedback háptico y sonoro opcional sincronizado con el evento visual.
 */
export function playSubtleCompletionFeedback(soundEnabled: boolean, hapticsEnabled: boolean): void {
  if (typeof window === 'undefined') return;
  if (hapticsEnabled && typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(10);
    } catch {
      // Ignorar si el dispositivo bloquea vibración
    }
  }
  if (!soundEnabled) return;
  try {
    const AudioCtor =
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    if (!audioCtx) audioCtx = new AudioCtor();
    if (audioCtx.state === 'suspended') {
      void audioCtx.resume();
    }
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.08);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.045, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // Silenciar si el navegador bloquea Web Audio
  }
}
