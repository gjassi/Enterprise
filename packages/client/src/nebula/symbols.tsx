import type { ReactElement } from 'react';
import type { NebulaSymbol } from '@enterprise/shared';

/** Neon colour per symbol; the glow uses the same colour. */
export const SYMBOL_COLOR: Record<NebulaSymbol, string> = {
  stardust: '#ffe45c',
  moon: '#bfe8ff',
  planet: '#ff9b3d',
  comet: '#3df2ff',
  rocket: '#ff4d6d',
  nebula: '#ff3df0',
};

const PATHS: Record<NebulaSymbol, ReactElement> = {
  stardust: (
    <>
      <path d="M32 6 L37 27 L58 32 L37 37 L32 58 L27 37 L6 32 L27 27 Z" fill="currentColor" />
      <circle cx="51" cy="13" r="3" fill="currentColor" />
      <circle cx="14" cy="50" r="2.4" fill="currentColor" />
    </>
  ),
  moon: <path d="M40 8 A25 25 0 1 0 56 44 A20 20 0 1 1 40 8 Z" fill="currentColor" />,
  planet: (
    <>
      <circle cx="32" cy="32" r="14" fill="currentColor" />
      <ellipse cx="32" cy="34" rx="27" ry="8" fill="none" stroke="currentColor" strokeWidth="4" transform="rotate(-18 32 32)" />
    </>
  ),
  comet: (
    <>
      <circle cx="44" cy="20" r="10" fill="currentColor" />
      <path d="M36 28 L8 56 M33 19 L12 40 M45 31 L24 52" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" />
    </>
  ),
  rocket: (
    <>
      <path d="M32 4 C44 14 46 30 42 44 H22 C18 30 20 14 32 4 Z" fill="currentColor" />
      <path d="M22 34 L12 48 L22 46 Z M42 34 L52 48 L42 46 Z" fill="currentColor" />
      <circle cx="32" cy="24" r="5" fill="#120424" />
      <path d="M26 48 L32 60 L38 48 Z" fill="#ffb347" />
    </>
  ),
  nebula: (
    <path
      d="M32 32 m0 0 c4 -1 6 3 4 6 c-3 5 -11 4 -13 -2 c-3 -8 5 -15 13 -14 c11 1 16 13 11 22 c-6 11 -22 12 -30 3 c-9 -10 -5 -27 8 -32"
      fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round"
    />
  ),
};

export function SymbolIcon({ s }: { s: NebulaSymbol }) {
  return (
    <svg viewBox="0 0 64 64" className="ln-sym" style={{ color: SYMBOL_COLOR[s] }} aria-hidden="true">
      {PATHS[s]}
    </svg>
  );
}
