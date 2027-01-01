'use client';

import { useId } from 'react';
import { ColorSwatchPicker } from '@/ui';
import { DYES, originalColor, type Dyeable } from '@/lib/dyes';
import styles from './picker.module.css';

const PIECE: Record<Dyeable, string> = { top: 'Top', bottom: 'Bottom', shoes: 'Shoe', hat: 'Hat' };

interface DyePickerProps {
  kind: Dyeable;
  /** The piece that is worn or tried on. */
  id: string;
  /** What it is dyed. Empty: nothing. */
  value: string | undefined;
  /** The player's own color, which some clothes have until they are dyed. */
  playerColor: string;
  onChange: (color: string) => void;
}

/** The color of one piece of clothing. Hats that aren't made of cloth have no colors to pick. */
export function DyePicker({ kind, id, value = '', playerColor, onChange }: DyePickerProps) {
  const label = useId();
  const original = originalColor(kind, id, playerColor);
  if (!original) return null;
  const name = value ? (DYES.find((d) => d.value.toLowerCase() === value.toLowerCase())?.label ?? 'Custom') : 'Original';
  return (
    <div className={styles.dye}>
      <span className={styles.label}>
        <span id={label}>{PIECE[kind]} color</span>
        <span className={styles.dyeName}>{name}</span>
      </span>
      <ColorSwatchPicker
        aria-labelledby={label}
        size="sm"
        swatches={[{ value: '', label: 'Original', fill: original }, ...DYES]}
        value={value}
        onChange={onChange}
      />
    </div>
  );
}
