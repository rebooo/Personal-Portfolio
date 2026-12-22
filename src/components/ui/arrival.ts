import { getReducedMotion } from '../../hooks/useReducedMotion';

// Milestones, not byte estimates. Native module imports only report completion.
export function advanceArrival(percent: number) {
  const bar = document.querySelector<HTMLElement>('#arrival [role=progressbar]');
  if (!bar || percent <= Number(bar.getAttribute('aria-valuenow'))) return;
  bar.setAttribute('aria-valuenow', String(percent));
  bar.querySelector('i')!.style.transform = `scaleX(${percent / 100})`;
}

export function shellReady() {
  const arrival = document.getElementById('arrival');
  if (!arrival) return;
  clearTimeout(Number(arrival.dataset.timer));
  arrival.querySelector('a')!.hidden = true;
  arrival.querySelector<HTMLElement>('[role=progressbar]')!.hidden = false;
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
  // Keep the original reveal concurrent with the camera move. No additional frame loop.
  const fade = arrival.animate({ opacity: [1, 0] }, { duration: 900, easing: 'ease-out', fill: 'forwards' });
  fade.onfinish = fade.oncancel = () => arrival.remove();
}
