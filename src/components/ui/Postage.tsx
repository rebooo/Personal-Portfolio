import { formatDate } from '../../data/loadChunks';
import type { Biome } from '../../types/chunk';
import { Stamp } from './Stamp';

/** Skies behind the stamps, one per island. */
const PAPER: Record<Biome, string> = {
  plains: '#9fd6c2',
  workshop: '#f3c98b',
  library: '#f6b7c1',
  beacon: '#8fc3e8',
  mountain: '#b9a4e0',
  arcade: '#f5a08e',
};

/** A perforated stamp, cancelled with the island's date. Letters without a date have never been posted. */
export function Postage({ name, date }: { name: Biome; date?: string }) {
  const [month, year] = date ? formatDate(date).toUpperCase().split(' ') : [];
  return (
    <span className="postage" aria-hidden="true" style={{ '--stamp': PAPER[name] } as React.CSSProperties}>
      <span className="face"><Stamp name={name} /></span>
      {date && (
        <svg className="cancel" viewBox="0 0 120 64">
          <g fill="none" stroke="currentColor" strokeWidth="2.4">
            <circle cx="32" cy="32" r="29" />
            <circle cx="32" cy="32" r="20" strokeWidth="1.4" />
            {[16, 26, 36, 46].map((y) => <path key={y} d={`M62 ${y}q7 -6 14 0t14 0t14 0t14 0`} />)}
          </g>
          <text x="32" y="31" textAnchor="middle">{month}</text>
          <text x="32" y="42" textAnchor="middle">{year}</text>
        </svg>
      )}
    </span>
  );
}
