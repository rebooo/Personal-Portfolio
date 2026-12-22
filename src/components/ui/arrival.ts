import { getReducedMotion } from '../../hooks/useReducedMotion';

/**
 * Milestones, not byte estimates: native module imports only report completion. Between two of them the bar eases
 * toward `reach`, always short of the next one, so it keeps moving but never shows a milestone early.
 * Durations stay well above a shader-compiling frame: a transition set inside one is already that old when it first paints.
 * With reduced motion it steps to the milestone itself. The first stage lives in atlas.css: it paints before this file loads.
 */
const STAGES: Record<number, { reach: number; seconds: number; step: string }> = {
  30: { reach: 62, seconds: 5, step: 'Gathering blocks' },
  65: { reach: 79, seconds: 1.8, step: 'Building terrain' },
  80: { reach: 96, seconds: 2.4, step: 'Lighting the lamps' },
};

export function advanceArrival(percent: number) {
  const bar = document.querySelector<HTMLElement>('#arrival [role=progressbar]');
  if (!bar || percent <= Number(bar.getAttribute('aria-valuenow'))) return;
  bar.setAttribute('aria-valuenow', String(percent));
  const stage = STAGES[percent];
  bar.style.setProperty('--at', String((!getReducedMotion() && stage?.reach) || percent));
  bar.style.setProperty('--over', `${stage?.seconds ?? 0.3}s`);
  if (stage) document.querySelector('#arrival small')!.textContent = stage.step;
}

export function shellReady() {
  const arrival = document.getElementById('arrival');
  if (!arrival) return;
  clearTimeout(Number(arrival.dataset.timer));
  arrival.querySelector('a')!.hidden = true;
  arrival.querySelector('small')!.hidden = false;
  advanceArrival(30);
}

export function dismissArrival() {
  const arrival = document.getElementById('arrival');
  if (!arrival || arrival.hasAttribute('data-done')) return;
  arrival.dataset.done = '';
  advanceArrival(100);
  if (getReducedMotion()) {
    arrival.remove();
    return;
  }
  // Runs alongside the camera move without a frame loop. The short hold lets the last cells fill before the sky clears.
  const fade = arrival.animate(
    [{ opacity: 1 }, { opacity: 1, offset: 0.16, easing: 'ease-out' }, { opacity: 0 }],
    { duration: 900, fill: 'forwards' },
  );
  fade.onfinish = fade.oncancel = () => arrival.remove();
}
