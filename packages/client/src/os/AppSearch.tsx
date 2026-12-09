import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { APP_IDS, type AppId } from '@enterprise/shared';
import { APPS } from './apps';
import { openAppMenu } from './appMenu';
import { openApp, os, useAvailable, useStore } from './store';

/** Rank an app against the query: prefix of the title, then of a word, then anywhere. -1 is no match. */
function rank(id: AppId, q: string): number {
  if (!q) return 0;
  const title = APPS[id].title.toLowerCase();
  if (title.startsWith(q)) return 0;
  if (title.split(/\s+/).some((w) => w.startsWith(q))) return 1;
  if (title.includes(q) || id.includes(q)) return 2;
  return -1;
}

/** Bar search over the apps you own. Run opens an app, or brings it forward if it's already running. */
export function AppSearch() {
  const available = useAvailable();
  const windows = useStore(os, (s) => s.windows);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // The bar clips its own paint, so the panel lives on the desktop root, anchored above the input.
  const [anchor, setAnchor] = useState<{ host: Element; left: number; bottom: number } | null>(null);

  useLayoutEffect(() => {
    if (!open) return setAnchor(null);
    const place = () => {
      const el = rootRef.current;
      const host = el?.closest('.cos');
      if (!el || !host) return;
      const r = el.getBoundingClientRect();
      setAnchor({ host, left: r.left, bottom: innerHeight - r.top + 6 });
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [open]);

  const q = query.trim().toLowerCase();
  const results = APP_IDS
    .filter(available)
    .map((id) => ({ id, r: rank(id, q) }))
    .filter((x) => x.r >= 0)
    .sort((a, b) => a.r - b.r || APPS[a.id].title.localeCompare(APPS[b.id].title))
    .map((x) => x.id);
  const cur = Math.min(sel, results.length - 1);

  // Close on a press outside the search and its right-click menu.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Element;
      if (!rootRef.current?.contains(t) && !panelRef.current?.contains(t) && !t.closest?.('.cos-menu')) setOpen(false);
    };
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [cur, open]);

  function run(id: AppId) {
    openApp(id);
    setQuery('');
    setSel(0);
    setOpen(false);
    inputRef.current?.blur();
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!results.length) return;
      setOpen(true);
      setSel((cur + (e.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length);
    } else if (e.key === 'Enter') {
      if (results[cur]) run(results[cur]!);
    } else if (e.key === 'Escape') {
      // Keep the desktop's Esc handler (focus the Terminal prompt) out of it.
      e.stopPropagation();
      if (query) { setQuery(''); setSel(0); } else { setOpen(false); inputRef.current?.blur(); }
    }
  }

  return (
    <div className="cos-search" ref={rootRef}>
      <input
        ref={inputRef}
        className="cos-search-input"
        type="search"
        placeholder="Search apps"
        aria-label="Search apps"
        role="combobox"
        aria-expanded={open}
        aria-controls="cos-search-results"
        aria-activedescendant={open && results[cur] ? `cos-search-${results[cur]}` : undefined}
        value={query}
        spellCheck={false}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQuery(e.target.value); setSel(0); setOpen(true); }}
        onKeyDown={onKey}
      />
      {open && anchor && createPortal(
        <div className="cos-search-panel" ref={panelRef} style={{ left: anchor.left, bottom: anchor.bottom }} onContextMenu={(e) => e.preventDefault()}>
          {results.length === 0 ? (
            <div className="cos-search-empty">No apps match “{query.trim()}”</div>
          ) : (
            <ul id="cos-search-results" role="listbox" ref={listRef} className="cos-search-list">
              {results.map((id, i) => {
                const app = APPS[id];
                const running = !!windows[id]?.open;
                return (
                  <li
                    key={id}
                    id={`cos-search-${id}`}
                    role="option"
                    aria-selected={i === cur}
                    className={i === cur ? 'sel' : undefined}
                    onPointerMove={() => { if (i !== cur) setSel(i); }}
                    onDoubleClick={() => run(id)}
                    onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setSel(i); openAppMenu(id, e.clientX, e.clientY); }}
                  >
                    <span className="cos-glyph small"><app.Icon /></span>
                    <span className="cos-search-name">{app.title}</span>
                    {running && <span className="cos-search-tag">running</span>}
                    <button className="cos-btn cos-search-run" tabIndex={-1} onClick={() => run(id)}>{running ? 'Open' : 'Run'}</button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>,
        anchor.host,
      )}
    </div>
  );
}
