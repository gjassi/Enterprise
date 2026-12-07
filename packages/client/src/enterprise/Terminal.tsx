import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

export interface ConsoleLine { text: string; kind: 'in' | 'out' | 'err' | 'sys' }

export function Terminal({ lines, onSubmit, complete, inputRef, asking = false }: {
  lines: ConsoleLine[];
  onSubmit: (line: string) => void;
  complete: (line: string) => { line: string; options: string[] };
  inputRef: React.RefObject<HTMLInputElement | null>;
  /** A y/n question is open: the prompt says so, and the answer stays out of history. */
  asking?: boolean;
}) {
  const [value, setValue] = useState('');
  const [history, setHistory] = useState<string[]>(() => JSON.parse(localStorage.getItem('enterprise.history') ?? '[]'));
  const [cursor, setCursor] = useState<number | null>(null);
  const [hint, setHint] = useState<string[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines]);

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      const line = value.trim();
      setValue('');
      setCursor(null);
      setHint([]);
      if (!line) return;
      if (asking && /^(y|yes|n|no)$/i.test(line)) return onSubmit(line);
      const next = [...history.filter((h) => h !== line), line].slice(-200);
      setHistory(next);
      localStorage.setItem('enterprise.history', JSON.stringify(next));
      onSubmit(line);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!history.length) return;
      const i = cursor === null ? history.length - 1 : Math.max(0, cursor - 1);
      setCursor(i);
      setValue(history[i]!);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cursor === null) return;
      const i = cursor + 1;
      if (i >= history.length) {
        setCursor(null);
        setValue('');
      } else {
        setCursor(i);
        setValue(history[i]!);
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      const r = complete(value);
      setValue(r.line);
      setHint(r.options.length > 1 ? r.options : []);
    }
  }

  return (
    <div className="terminal">
      <div className="console" ref={scrollRef}>
        {lines.map((l, i) => (
          <div key={i} className={`cl cl-${l.kind}`}>{l.kind === 'in' ? `> ${l.text}` : l.text}</div>
        ))}
      </div>
      {hint.length > 0 && <div className="hint">{hint.join('   ')}</div>}
      <label className="prompt">
        <span className="ps1">{asking ? '(y/n)' : 'enterprise$'}</span>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => { setValue(e.target.value); setHint([]); }}
          onKeyDown={onKeyDown}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
          aria-label="Command line"
        />
      </label>
    </div>
  );
}
