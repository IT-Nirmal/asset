import React, { useEffect, useRef, useState } from 'react';

/**
 * Smooth animated KPI counter (cubic ease-out) using requestAnimationFrame.
 */
export default function CountUp({ value = 0, duration = 650, prefix = '', suffix = '' }) {
  const target = Number(value) || 0;
  const [display, setDisplay] = useState(target);
  const prevRef = useRef(0);

  useEffect(() => {
    if (typeof window === 'undefined') {
      setDisplay(target);
      return;
    }
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (reduced) {
      setDisplay(target);
      prevRef.current = target;
      return;
    }

    const startVal = prevRef.current;
    const startTime = performance.now();
    let rafId = null;

    const tick = (now) => {
      const progress = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + (target - startVal) * eased));
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = target;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [target, duration]);

  return (
    <>
      {prefix}
      {display.toLocaleString('en-IN')}
      {suffix}
    </>
  );
}
