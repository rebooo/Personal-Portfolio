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
      <div className="pointer-events-auto mx-auto flex max-w-6xl flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-white/10 bg-slate-950/75 p-2 text-slate-50 shadow-2xl backdrop-blur-xl">
        <div className="order-1 flex min-h-11 items-center gap-2 pl-1 pr-2">
          <GrassBlockIcon />
          <div className="leading-tight">
            <div className="text-sm font-bold">Jimmy He</div>
            <div className="hidden font-pixel text-[9px] uppercase tracking-wider text-slate-400 sm:block">
              Voxel Portfolio
            </div>
          </div>
        </div>

        <div className="order-2 ml-auto sm:order-3 sm:ml-0">
          <DayNightToggle />
        </div>

        <nav
          aria-label="Sections"
          className="glass-scroll order-3 flex w-full gap-1 overflow-x-auto sm:order-2 sm:w-auto sm:flex-1 sm:justify-center"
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
