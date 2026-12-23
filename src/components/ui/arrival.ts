import { getReducedMotion } from '../../hooks/useReducedMotion';

/**
 * Milestones, not byte estimates: native module imports only report completion. Between two of them the bar eases
 * toward `reach`, always short of the next one, so it keeps moving but never shows a milestone early.
 * Durations outlast the slow case: the six-second map timeout, a throttled phone building the canvas, a cold compile.
 * Chrome starts a replaced transition at the last frame's time, so after a long task it is already that much older.
 * Each pace therefore sets off at about the speed the previous one had reached. A steeper start shows as a jump.
 * `calm` replaces it when the app beats the first paint, as on a cold desktop: the bar is already moving, unseen, while
 * that paint is held up, and would first appear mid-leap. It sets off slower and stays steadier through later stalls.
 * With reduced motion it steps to the milestone itself. The first stage lives in arrival.css, before this file loads.
 */
const STAGES: Record<number, { reach: number; seconds: number; pace: string; calm: string; step: string }> = {
  30: { reach: 62, seconds: 8, pace: '.08,.6,.1,1', calm: '.25,.35,.3,1', step: 'Gathering blocks' },
  65: { reach: 79, seconds: 2.5, pace: '.25,.5,.3,1', calm: '.25,.35,.3,1', step: 'Building terrain' },
  80: { reach: 96, seconds: 4, pace: '.18,.6,.3,1', calm: '.3,.5,.5,1', step: 'Lighting the lamps' },
};

// Only change the caption for a sustained wait. A timer that fires late was held up by the work it is naming, which
// has usually just finished, so wait again rather than flash a new caption on the way out.
const SUSTAINED = 1200;
let captionTimer: number | undefined;

function captionLater(step: string) {
  const due = performance.now() + SUSTAINED;
  captionTimer = window.setTimeout(() => {
    if (performance.now() - due > 100) return captionLater(step);
    const label = document.querySelector('#arrival small');
    if (!label) return;
    label.querySelectorAll('[aria-hidden]').forEach(old => old.remove()); // keep only the caption fading out
    const next = document.createElement('span');
    next.textContent = step;
    label.lastElementChild?.setAttribute('aria-hidden', 'true');
    label.append(next);
  }, SUSTAINED);
}

let beatPaint = false;

export function advanceArrival(percent: number) {
  const bar = document.querySelector<HTMLElement>('#arrival:not([data-done]) [role=progressbar]');
  if (!bar || percent <= Number(bar.getAttribute('aria-valuenow'))) return;
  bar.setAttribute('aria-valuenow', String(percent));
  const stage = STAGES[percent];
  bar.style.setProperty('--at', String(stage?.reach ?? percent));
  bar.style.setProperty('--confirmed', String(percent));
  if (stage) {
    // Fast downloads leave the bar far behind, so it travels a little quicker.
    const haste = Math.min(1, Math.max(0.85, performance.now() / 1200));
    bar.style.setProperty('--over', `${stage.seconds * haste}s`);
    // Ask again at 65: a warm load has painted by then, though the browser can be late to say so at 30.
    if (percent < 80) beatPaint = !performance.getEntriesByType('paint').length;
    bar.style.setProperty('--pace', `cubic-bezier(${beatPaint ? stage.calm : stage.pace})`);
  }
  clearTimeout(captionTimer);
  if (stage) captionLater(stage.step);
}

export function shellReady() {
  const arrival = document.getElementById('arrival');
  if (!arrival) return;
  clearTimeout(Number(arrival.dataset.timer));
  arrival.querySelector('a')!.hidden = true;
  arrival.querySelector('small')!.hidden = false;
  advanceArrival(30);
}

export function dismissArrival(sceneReady: boolean) {
  const arrival = document.getElementById('arrival');
  if (!arrival || arrival.hasAttribute('data-done')) return;
  if (sceneReady) advanceArrival(100);
  clearTimeout(captionTimer);
  arrival.dataset.done = sceneReady ? 'map' : 'fallback';
  arrival.inert = true;
  if (getReducedMotion()) {
    arrival.remove();
    return;
  }
  // The near banks leave last, independently of the sky. On failure go straight to the usable Projects view.
  const last = sceneReady ? 'part-clouds' : 'clear-sky';
  const remove = () => {
    clearTimeout(timer);
    arrival.remove();
  };
  const timer = window.setTimeout(remove, sceneReady ? 1500 : 400); // if the animation never runs, as in a hidden tab
  const finish = (event: AnimationEvent) => {
    if (event.animationName === last) remove();
  };
  arrival.addEventListener('animationend', finish);
  arrival.addEventListener('animationcancel', finish); // styles took the animation away halfway
}
