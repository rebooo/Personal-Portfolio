import { useWorldStore } from '../../state/useWorldStore';

/** The four hours worth stopping at; the dial eases onto them when it is let go nearby. */
const HOURS = [
  { at: 0, name: 'Dawn' },
  { at: 0.33, name: 'Midday' },
  { at: 0.62, name: 'Golden hour' },
  { at: 1, name: 'Night' },
] as const;
const nearest = (t: number) => HOURS.reduce((a, b) => (Math.abs(b.at - t) < Math.abs(a.at - t) ? b : a));
const nameOf = (t: number) => (t > 0.7 && t < 0.88 ? 'Sunset' : nearest(t).name);

const SUN = ['..wwww..', '.wyyyyw.', 'wyyyyyyw', 'wyyyyyyw', 'wyyyyyyw', 'wyyyyyyw', '.wyyyyw.', '..wwww..'];
const MOON = ['..www...', '.wwb....', 'wwb.....', 'wwb.....', 'wwb.....', 'wwwb...w', '.wwwwww.', '..wwww..'];
const INK: Record<string, string> = { w: '#fffdf0', y: '#ffd75e', b: '#b9c8f5' };

/** Drag the sun across the sky, or tap to send it there: a native range input, so arrow keys work too. */
export function SunDial() {
  const time = useWorldStore((s) => s.time);
  const setTime = useWorldStore((s) => s.setTime);
  const settle = () => {
    const hour = nearest(useWorldStore.getState().time);
    if (Math.abs(hour.at - useWorldStore.getState().time) < 0.07) setTime(hour.at);
  };
  const night = time > 0.86;
  return (
    <label className="sun-dial" title="Drag the sun">
      <span className="sky" aria-hidden="true" />
      <span className="orb" aria-hidden="true" style={{ left: `calc(15px + (100% - 30px) * ${time})`, top: `${72 - Math.sin(Math.PI * Math.min(1, time * 0.86 + 0.07)) * 44}%` }}>
        <svg viewBox="0 0 8 8" shapeRendering="crispEdges">
          {(night ? MOON : SUN).flatMap((row, y) => [...row].map((c, x) => (c === '.' ? null : <rect key={`${x}${y}`} x={x} y={y} width="1" height="1" fill={INK[c]} />)))}
        </svg>
      </span>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={time}
        aria-label="Time of day"
        aria-valuetext={nameOf(time)}
        onChange={(e) => setTime(Number(e.target.value))}
        onPointerUp={settle}
      />
    </label>
  );
}

/** Keeps the page's ink in step with the sky (see `data-hour` in atlas.css). */
export const hourOf = (t: number) => (t < 0.17 ? 'dawn' : t < 0.48 ? 'day' : t < 0.83 ? 'golden' : 'night');
