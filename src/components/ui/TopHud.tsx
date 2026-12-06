import { chunks } from '../../data/loadChunks';
import { resolveAsset } from '../../lib/links';
import { useWorldStore, type ListView } from '../../state/useWorldStore';
import { DayNightToggle } from './DayNightToggle';
import { FileIcon, MapIcon } from './icons';

import wordmark from './wordmark.svg';

export function TopHud() {
  const listView = useWorldStore((s) => s.listView);
  const openList = useWorldStore((s) => s.openList);
  const select = useWorldStore((s) => s.select);

  const personal = chunks.find(c => c.category === 'personal');
  const selectedId = useWorldStore(s => s.selectedId);
  const personalOpen = !!personal && selectedId === personal.id;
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

  return (
    <header className="map-header">
      <div className="map-hud">
        <h1 className="maker-name"><img src={wordmark} alt="Jimmy He" /><span>Voxel portfolio</span></h1>
        <div className="light-switch"><DayNightToggle /></div>
        <nav aria-label="Sections" className="map-nav">
          <button type="button" onClick={goMap} aria-pressed={listView === null && !personalOpen}>
            <MapIcon className="hidden h-4 w-4 sm:block" />
            <span>Map<span className="map-long"> View</span></span>
          </button>
          <button
            type="button"
            onClick={() => goList('projects')}
            aria-pressed={listView === 'projects'}
          >
            Projects
          </button>
          <button
            type="button"
            onClick={() => goList('timeline')}
            aria-pressed={listView === 'timeline'}
          >
            Timeline
          </button>
          {personal && (
            <button type="button" aria-pressed={personalOpen} onClick={() => { openList(null); select(personal.id); }}>
              Side Quests
            </button>
          )}
          {resumeHref ? (
            <a href={resumeHref} target="_blank" rel="noopener noreferrer">
              <FileIcon className="hidden h-4 w-4 sm:block" />
              Resume
            </a>
          ) : (
            <button type="button" onClick={fallbackResume}>
              <FileIcon className="hidden h-4 w-4 sm:block" />
              Resume
            </button>
          )}
        </nav>
      </div>
    </header>
  );
}
