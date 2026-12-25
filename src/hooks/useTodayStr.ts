import { useEffect, useState } from 'react';
import { getTodayStr } from '../lib/dateUtils';

/**
 * Devuelve la fecha local actual (YYYY-MM-DD) y se actualiza al cruzar medianoche
 * o al volver a enfocar la pestaña.
 */
export function useTodayStr(): string {
  const [todayStr, setTodayStr] = useState<string>(() => getTodayStr());

  useEffect(() => {
    let timer: number | null = null;

    const scheduleMidnightRefresh = () => {
      if (timer !== null) {
        window.clearTimeout(timer);
      }
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1,
        0,
        0,
        1,
        0
      );
      const delay = Math.max(1000, nextMidnight.getTime() - now.getTime());
      timer = window.setTimeout(() => {
        setTodayStr(getTodayStr());
        scheduleMidnightRefresh();
      }, delay);
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        const current = getTodayStr();
        setTodayStr((prev) => (prev === current ? prev : current));
        scheduleMidnightRefresh();
      }
    };

    scheduleMidnightRefresh();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return todayStr;
}
