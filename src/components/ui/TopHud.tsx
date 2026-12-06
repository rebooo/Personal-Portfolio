import { chunks } from '../../data/loadChunks';
import { resolveAsset } from '../../lib/links';
import { useWorldStore, type ListView } from '../../state/useWorldStore';
import { DayNightToggle } from './DayNightToggle';
import { FileIcon, GrassBlockIcon, MapIcon } from './icons';

const tabBase =
  'inline-flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition-colors';
const tabIdle = 'text-slate-200 hover:bg-white/10 hover:text-white';
const tabActive = 'bg-white text-slate-950';

export function TopHud() {
  const listView = useWorldStore((s) => s.listView);
  const openList = useWorldStore((s) => s.openList);
  const select = useWorldStore((s) => s.select);

  const resumeChunk = chunks.find((c) => c.links?.resume);
  const resumeHref = resumeChunk?.links?.resume ? resolveAsset(resumeChunk.links.resume) : null;

  const goMap = () => {
    openList(null);
    select(null);
  };
  const goList = (view: Exclude<ListView, null>) => {
    select(null);
    openList(view);
  };
  const fallbackResume = () => {
    const target = chunks.find((c) => c.category === 'experience') ?? chunks.find((c) => c.id === 'library');
    if (!target) return;
    openList(null);
    select(target.id);
  };

  const tab = (active: boolean) => `${tabBase} ${active ? tabActive : tabIdle}`;

  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-30 px-3 pt-3 sm:px-4">
      {/* ≥ md: 3-column grid, so the nav sits in the exact centre whatever the widths of the brand and the toggle.
          < md: brand + toggle on row 1, the (centred when it fits, otherwise scrollable) nav on row 2. */}
      <div className="pointer-events-auto mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-center gap-x-3 gap-y-2 rounded-2xl border border-white/10 bg-slate-950/75 p-2 text-slate-50 shadow-2xl backdrop-blur-xl md:grid-cols-[1fr_auto_1fr]">
        <div className="col-start-1 row-start-1 flex min-h-11 items-center gap-2 justify-self-start pl-1 pr-2">
          <GrassBlockIcon />
          <div className="leading-tight">
            <div className="text-sm font-bold">Jimmy He</div>
            <div className="hidden font-pixel text-[9px] uppercase tracking-wider text-slate-400 sm:block">
              Voxel Portfolio
            </div>
          </div>
        </div>

        <div className="col-start-2 row-start-1 justify-self-end md:col-start-3">
          <DayNightToggle />
        </div>

        <nav
          aria-label="Sections"
          className="glass-scroll col-span-full row-start-2 flex min-w-0 max-w-full justify-self-stretch gap-1 overflow-x-auto md:col-span-1 md:col-start-2 md:row-start-1 md:justify-self-center [&>*:first-child]:ml-auto [&>*:last-child]:mr-auto"
        >
          <button type="button" onClick={goMap} aria-pressed={listView === null} className={tab(listView === null)}>
            <MapIcon className="hidden h-4 w-4 sm:block" />
            Map View
          </button>
          <button
            type="button"
            onClick={() => goList('projects')}
            aria-pressed={listView === 'projects'}
            className={tab(listView === 'projects')}
          >
            Projects
          </button>
          <button
            type="button"
            onClick={() => goList('timeline')}
            aria-pressed={listView === 'timeline'}
            className={tab(listView === 'timeline')}
          >
            Timeline
          </button>
          {resumeHref ? (
            <a href={resumeHref} target="_blank" rel="noopener noreferrer" className={tab(false)}>
              <FileIcon className="hidden h-4 w-4 sm:block" />
              Resume
            </a>
          ) : (
            <button type="button" onClick={fallbackResume} className={tab(false)}>
              <FileIcon className="hidden h-4 w-4 sm:block" />
              Resume
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
