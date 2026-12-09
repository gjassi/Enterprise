import { isStoreApp, type AppId } from '@enterprise/shared';
import { APPS } from './apps';
import { uninstall } from '../cosmostore/installer';
import { closeApp, openApp, openMenu, os, pinApp, setOnDesk, unpinApp, type MenuItem } from './store';

/**
 * Right-click menu for an app (desktop icon, search result): open or close,
 * pin, desktop, then uninstall for store apps, which asks once more first.
 */
export function openAppMenu(id: AppId, x: number, y: number) {
  const s = os.get();
  const running = !!s.windows[id]?.open;
  const items: MenuItem[] = [
    { label: running ? 'Open' : 'Run', action: () => openApp(id) },
    ...(running ? [{ label: 'Close', action: () => closeApp(id) }] : []),
    s.pinned.includes(id) ? { label: 'Unpin from bar', action: () => unpinApp(id) } : { label: 'Pin to bar', action: () => pinApp(id) },
    s.icons[id] ? { label: 'Remove from desktop', action: () => setOnDesk(id, false) } : { label: 'Add to desktop', action: () => setOnDesk(id, true) },
  ];
  if (isStoreApp(id)) {
    items.push({
      label: 'Uninstall…',
      separatorBefore: true,
      action: () => openMenu(x, y, [
        { label: `Uninstall ${APPS[id].title}?`, disabled: true, action: () => {} },
        { label: 'Keep', separatorBefore: true, action: () => {} },
        { label: 'Confirm uninstall', action: () => uninstall(id) },
      ]),
    });
  }
  openMenu(x, y, items);
}
