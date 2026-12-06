import { useRef, useState } from 'react';
import {
  BUILTIN_WALLPAPERS, THEMES, THEME_NAMES, UI_SCALES, WALLPAPER_MAX_BYTES, WALLPAPER_NAMES, WALLPAPER_TYPES,
  sanitizeOsState, type ThemeId,
} from '@enterprise/shared';
import type { AppProps } from './apps';
import { os, ui, useStore } from './store';
import { useSession } from './session';

/** Swatches use the theme's own variables, scoped by data-theme on the preview. */
const SWATCH_VARS = ['--win-frame', '--win-title-bg', '--term-bg', '--term-fg', '--bar-bg'];

export function Settings(_: AppProps) {
  const section = useStore(ui, (u) => u.settingsSection);
  const setSection = (s: 'appearance' | 'about') => ui.set((u) => ({ ...u, settingsSection: s }));
  return (
    <div className="cos-settings">
      <nav>
        <button className={section === 'appearance' ? 'active' : ''} onClick={() => setSection('appearance')}>Appearance</button>
        <button className={section === 'about' ? 'active' : ''} onClick={() => setSection('about')}>About COS-9</button>
      </nav>
      <div className="cos-settings-body">{section === 'appearance' ? <Appearance /> : <About />}</div>
    </div>
  );
}

function Appearance() {
  const wallpaper = useStore(os, (s) => s.wallpaper);
  const wallpaperAt = useStore(os, (s) => s.wallpaperAt);
  const theme = useStore(os, (s) => s.theme);
  const uiScale = useStore(os, (s) => s.uiScale);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setError('');
    if (!(WALLPAPER_TYPES as readonly string[]).includes(file.type)) return setError('Choose a PNG, JPEG, WebP or GIF image.');
    if (file.size > WALLPAPER_MAX_BYTES) return setError(`That image is ${(file.size / 1048576).toFixed(1)} MB; the limit is ${WALLPAPER_MAX_BYTES / 1048576} MB.`);
    setBusy(true);
    try {
      const r = await fetch('/api/os/wallpaper', { method: 'PUT', headers: { 'content-type': file.type }, body: file, credentials: 'same-origin' });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return setError(data.error ?? (r.status === 413 ? 'That image is too large.' : `Upload failed (${r.status}).`));
      const fresh = sanitizeOsState(data.state);
      os.set((s) => ({ ...s, wallpaper: fresh.wallpaper, wallpaperAt: fresh.wallpaperAt }));
    } catch {
      setError('Upload failed. Check your connection and try again.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <>
      <h2>APPEARANCE</h2>

      <h3>Wallpaper</h3>
      <div className="cos-tiles">
        {BUILTIN_WALLPAPERS.map((id) => (
          <button key={id} className={`cos-tile ${wallpaper === id ? 'active' : ''}`} onClick={() => os.set((s) => ({ ...s, wallpaper: id }))}>
            <span className="cos-tile-preview" style={{ display: 'block' }}><span className={`wp wp-${id}`} /></span>
            <span className="cos-tile-label">{WALLPAPER_NAMES[id]}</span>
          </button>
        ))}
        {wallpaperAt && (
          <button className={`cos-tile ${wallpaper === 'custom' ? 'active' : ''}`} onClick={() => os.set((s) => ({ ...s, wallpaper: 'custom' }))}>
            <span className="cos-tile-preview" style={{ display: 'block' }}>
              <span className="wp wp-custom" style={{ backgroundImage: `url(/api/os/wallpaper?v=${wallpaperAt})` }} />
            </span>
            <span className="cos-tile-label">Your image</span>
          </button>
        )}
      </div>
      <div style={{ marginTop: '0.8rem', display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
        <button className="cos-btn" disabled={busy} onClick={() => fileRef.current?.click()}>{busy ? 'Uploading…' : 'Upload from this device…'}</button>
        <input ref={fileRef} type="file" accept={WALLPAPER_TYPES.join(',')} hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
      </div>
      <p className="cos-note">PNG, JPEG, WebP or GIF, up to {WALLPAPER_MAX_BYTES / 1048576} MB. Stored with your account.</p>
      {error && <p className="cos-error" role="alert">{error}</p>}

      <h3>Theme</h3>
      <div className="cos-tiles">
        {THEMES.map((id: ThemeId) => (
          <button key={id} className={`cos-tile ${theme === id ? 'active' : ''}`} onClick={() => os.set((s) => ({ ...s, theme: id }))}>
            <span className="cos-tile-preview" data-theme={id} style={{ display: 'block' }}>
              <span className="theme-swatch">{SWATCH_VARS.map((v) => <span key={v} style={{ background: `var(${v})` }} />)}</span>
            </span>
            <span className="cos-tile-label">{THEME_NAMES[id]}</span>
          </button>
        ))}
      </div>

      <h3>UI scale</h3>
      <div className="cos-seg" role="radiogroup" aria-label="UI scale">
        {UI_SCALES.map((s) => (
          <button key={s} role="radio" aria-checked={uiScale === s} className={uiScale === s ? 'active' : ''} onClick={() => os.set((st) => ({ ...st, uiScale: s }))}>
            {Math.round(s * 100)}%
          </button>
        ))}
      </div>
      <p className="cos-note">Scales all of COS-9 and its apps, text included.</p>
    </>
  );
}

function About() {
  const session = useSession();
  return (
    <>
      <h2>ABOUT COS-9</h2>
      <p>COS-9 // Core Operating Standard</p>
      <p className="cos-note">Provided by Cosmos Astro-Logic Corp. All Rights Reserved.</p>
      <h3>Operator</h3>
      <p>{session.email}</p>
      <button className="cos-btn" onClick={() => session.logout()}>Log out</button>
      <h3>Shortcuts</h3>
      <p className="cos-note">Ctrl+K (or Cmd+K): focus the Enterprise Terminal prompt. Esc: close a menu, otherwise focus the prompt.</p>
      <p className="cos-note">Right-click the wallpaper for full screen and wallpaper options.</p>
    </>
  );
}
