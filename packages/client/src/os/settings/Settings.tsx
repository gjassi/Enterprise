import type { ComponentType } from 'react';
import type { AppProps } from '../appDef';
import { ui, useStore, type SettingsSection } from '../store';
import { Appearance } from './Appearance';
import { System } from './System';
import { Account } from './Account';
import { About } from './About';

/** Settings pages in sidebar order. To add one, write its component and list it here (and in SettingsSection). */
const SECTIONS: { id: SettingsSection; label: string; Page: ComponentType }[] = [
  { id: 'appearance', label: 'Appearance', Page: Appearance },
  { id: 'system', label: 'System', Page: System },
  { id: 'account', label: 'Account', Page: Account },
  { id: 'about', label: 'About COS-9', Page: About },
];

export function Settings(_: AppProps) {
  const section = useStore(ui, (u) => u.settingsSection);
  const current = SECTIONS.find((s) => s.id === section) ?? SECTIONS[0]!;
  return (
    <div className="cos-settings">
      <nav aria-label="Settings sections">
        {SECTIONS.map(({ id, label }) => (
          <button key={id} className={id === current.id ? 'active' : ''} aria-current={id === current.id ? 'page' : undefined}
            onClick={() => ui.set((u) => ({ ...u, settingsSection: id }))}>
            {label}
          </button>
        ))}
      </nav>
      <div className="cos-settings-body" key={current.id}><current.Page /></div>
    </div>
  );
}
