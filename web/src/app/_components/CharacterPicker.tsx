'use client';

import Image from 'next/image';
import { useId, useRef, type KeyboardEvent } from 'react';
import { CHARACTERS, characterPortrait } from '@/lib/characters';
import picker from './picker.module.css';
import styles from './character.module.css';

/** Choose the 3D character you play as. All of them are free. */
export function CharacterPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const labelId = useId();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const index = CHARACTERS.findIndex((c) => c.id === value);

  const onKey = (e: KeyboardEvent, i: number) => {
    const n = CHARACTERS.length;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(CHARACTERS[next].id);
    refs.current[next]?.focus();
  };

  return (
    <div className={picker.group}>
      <span className={picker.label} id={labelId}>
        Character
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className={styles.grid}>
        {CHARACTERS.map((c, i) => (
          <button
            key={c.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={i === index}
            tabIndex={i === index || (index === -1 && i === 0) ? 0 : -1}
            className={`${picker.tile} ${styles.tile}`}
            onClick={() => onChange(c.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            <Image src={characterPortrait(c.id)} alt="" width={96} height={112} unoptimized className={styles.portrait} />
            <span>{c.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
