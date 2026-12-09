/**
 * What an app is to COS-9. Each app describes itself in one manifest,
 * `packages/client/src/<app>/manifest.tsx`, made with defineApp; the registry
 * (`os/apps.ts`) only lists the manifests. The app's code is loaded on demand:
 * the manifest is small and eager, the component is a separate chunk.
 */
import { lazy, type ComponentType } from 'react';
import type { AppId, StoreAppId } from '@enterprise/shared';

/** What every app receives from its window. */
export interface AppProps {
  /** Window is open, not minimized, not covered, and the tab is visible: poll and animate only when true. */
  active: boolean;
  focused: boolean;
  close: () => void;
}

/** CosmoStore listing. Every store app has one; built-in apps have none. */
export interface StoreListing {
  publisher: string;
  summary: string;
  /** Shown when uninstalling: what's kept. */
  uninstallNote?: string;
  /** Made-up package size in KB. Never shown; it only sets how long the simulated download takes. */
  sizeKb: number;
}

interface Base<Id extends AppId> {
  id: Id;
  /** Window title, bar tooltip, search. */
  title: string;
  /** Desktop icon caption; \n breaks the line. */
  label: string;
  Icon: ComponentType;
  defaultSize: { w: number; h: number };
  minSize: { w: number; h: number };
}

type StoreFields<Id extends AppId> = Id extends StoreAppId ? { store: StoreListing } : { store?: undefined };

/** A manifest as written: the component comes from `load`, which should be a dynamic import. */
export type Manifest<Id extends AppId> = Base<Id> & StoreFields<Id> & {
  load: () => Promise<ComponentType<AppProps>>;
};

export type AppDef<Id extends AppId = AppId> = Id extends AppId ? Base<Id> & StoreFields<Id> & {
  /** Lazy: render it inside <Suspense>. */
  component: ComponentType<AppProps>;
  /** Fetch the app's code ahead of opening it. Safe to call any number of times. */
  preload: () => Promise<unknown>;
} : never;

export function defineApp<Id extends AppId>(m: Manifest<Id>): AppDef<Id> {
  const { load, ...rest } = m;
  let loading: Promise<{ default: ComponentType<AppProps> }> | null = null;
  const preload = () => (loading ??= load().then(
    (component) => ({ default: component }),
    (err) => { loading = null; throw err; }, // a failed chunk can be retried on the next open
  ));
  return { ...rest, component: lazy(preload), preload } as unknown as AppDef<Id>;
}
