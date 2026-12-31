'use client';

import { useId } from 'react';
import { AVATAR_COLORS, Avatar, ColorSwatchPicker, HatGlyph, Panel, SegmentedControl, Select } from '@/ui';
import type { Avatar as AvatarData, Cue, Hat } from '@/lib/types';
import styles from './auth.module.css';

const HATS: Array<{ value: Hat; label: string }> = [
  { value: 'none', label: 'No hat' },
  { value: 'cap', label: 'Cap' },
  { value: 'fedora', label: 'Fedora' },
  { value: 'beanie', label: 'Beanie' },
  { value: 'crown', label: 'Crown' },
];

const CUES: Array<{ value: Cue; label: string }> = [
  { value: 'walnut', label: 'Walnut' },
  { value: 'ebony', label: 'Ebony' },
  { value: 'maple', label: 'Maple' },
];

function HatPreview({ hat }: { hat: Hat }) {
  return (
    <span className={styles.hatOption} aria-hidden="true">
      <svg viewBox="2 0 60 30" width="26" height="14">
        {hat === 'none' ? (
          <path d="M20 22h24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" opacity="0.5" />
        ) : (
          <HatGlyph hat={hat} />
        )}
      </svg>
    </span>
  );
}

export function AvatarPreview({ avatar, name }: { avatar: AvatarData; name: string }) {
  const cue = CUES.find((c) => c.value === avatar.cue)?.label ?? 'Walnut';
  return (
    <Panel tone="cloth" className={styles.preview} aria-live="polite">
      <Avatar avatar={avatar} name={name || '?'} size={132} decorative />
      <p className={styles.previewName}>{name || 'Your name'}</p>
      <p className={styles.previewMeta}>{cue} cue</p>
    </Panel>
  );
}

/** Color, hat and cue pickers for the preset avatar. */
export function AvatarFields({ value, onChange }: { value: AvatarData; onChange: (a: AvatarData) => void }) {
  const colorLabel = useId();
  const cueLabel = useId();
  return (
    <>
      <div className={styles.group}>
        <span className={styles.groupLabel} id={colorLabel}>
          Ball color
        </span>
        <ColorSwatchPicker
          aria-labelledby={colorLabel}
          swatches={AVATAR_COLORS}
          value={value.color}
          onChange={(color) => onChange({ ...value, color })}
        />
      </div>
      <Select<Hat>
        label="Hat"
        options={HATS.map((h) => ({ ...h, icon: <HatPreview hat={h.value} /> }))}
        value={value.hat}
        onChange={(hat) => onChange({ ...value, hat })}
      />
      <div className={styles.group}>
        <span className={styles.groupLabel} id={cueLabel}>
          Cue
        </span>
        <SegmentedControl<Cue>
          aria-labelledby={cueLabel}
          options={CUES}
          value={value.cue}
          onChange={(cue) => onChange({ ...value, cue })}
        />
      </div>
    </>
  );
}

export const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;

export function usernameProblem(name: string): string | null {
  const n = name.trim();
  if (n.length < 3) return 'Use at least 3 characters.';
  if (n.length > 20) return 'Use 20 characters or fewer.';
  if (!USERNAME_RE.test(n)) return 'Use letters, numbers and underscores only.';
  return null;
}
