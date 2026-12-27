import { useEffect, useRef, useState } from 'react';
import { CHECKBOX_TICK_MS } from '../components/AnimatedCheckbox';
import { prefersReducedMotion } from '../utils/prefers-reduced-motion';

/** Keeps a just-ticked row among the open ones until its checkbox has finished ticking. */
export function useTicking() {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const hold = (id: string) => {
    if (prefersReducedMotion()) {
      return;
    }
    window.clearTimeout(timers.current.get(id));
    setIds((current) => new Set(current).add(id));
    timers.current.set(
      id,
      window.setTimeout(() => {
        timers.current.delete(id);
        setIds((current) => {
          const next = new Set(current);
          next.delete(id);
          return next;
        });
      }, CHECKBOX_TICK_MS)
    );
  };

  return { has: (id: string) => ids.has(id), hold };
}
