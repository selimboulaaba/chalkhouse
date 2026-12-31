'use client';

import Image from 'next/image';
import { useEffect, useEffectEvent, useId } from 'react';
import { AVATAR_COLORS, Avatar, ColorSwatchPicker } from '@/ui';
import { characterPortrait, randomStarter, resolveCharacter } from '@/lib/characters';
import { cosmeticById } from '@/lib/economy';
import { useSession } from '@/lib/session';
import type { Avatar as AvatarData, Cloth, Cue, Hat } from '@/lib/types';
import { CharacterPicker } from './CharacterPicker';
import { CosmeticPicker } from './CosmeticPicker';
import styles from './auth.module.css';

export function AvatarPreview({ avatar, name }: { avatar: AvatarData; name: string }) {
  const cue = cosmeticById('cue', avatar.cue)?.name ?? 'Walnut';
  const character = resolveCharacter(avatar.character, name || 'You');
  return (
    <div className={styles.preview} aria-live="polite">
      <div className={styles.stage} style={{ backgroundColor: avatar.color }}>
        <Image src={characterPortrait(character.id)} alt="" width={288} height={336} unoptimized className={styles.portrait} />
      </div>
      <div className={styles.previewId}>
        <Avatar avatar={avatar} name={name || '?'} size={64} decorative />
        <div className={styles.previewText}>
          <p className={styles.previewName}>{name || 'Your name'}</p>
          <p className={styles.previewMeta}>
            {character.label}, {cue.toLowerCase()} cue
          </p>
        </div>
      </div>
    </div>
  );
}

interface AvatarFieldsProps {
  value: AvatarData;
  onChange: (a: AvatarData) => void;
  /** First sign-in: only what everyone has, and nothing about the shop yet. */
  freeOnly?: boolean;
}

/** Character, color, hat, cue and cloth pickers. */
export function AvatarFields({ value, onChange, freeOnly }: AvatarFieldsProps) {
  const colorLabel = useId();
  const username = useSession((s) => s.user?.username);
  // New players start with a character of their own, which they can change here.
  const pickStarter = useEffectEvent(() => onChange({ ...value, character: randomStarter() }));
  const missing = !username && !value.character;
  useEffect(() => {
    if (missing) pickStarter();
  }, [missing]);
  return (
    <>
      <CharacterPicker
        value={value.character || (username ? resolveCharacter(undefined, username).id : '')}
        onChange={(character) => onChange({ ...value, character })}
      />
      <div className={styles.group}>
        <span className={styles.groupLabel} id={colorLabel}>
          Ball and outfit color
        </span>
        <ColorSwatchPicker
          aria-labelledby={colorLabel}
          swatches={AVATAR_COLORS}
          value={value.color}
          onChange={(color) => onChange({ ...value, color })}
        />
      </div>
      <CosmeticPicker
        kind="hat"
        label="Hat"
        value={value.hat}
        onChange={(hat) => onChange({ ...value, hat: hat as Hat })}
        freeOnly={freeOnly}
      />
      <CosmeticPicker
        kind="cue"
        label="Cue"
        value={value.cue}
        onChange={(cue) => onChange({ ...value, cue: cue as Cue })}
        freeOnly={freeOnly}
      />
      {/* Only one cloth is free, so there is nothing to choose on the first sign-in. */}
      {freeOnly ? null : (
        <CosmeticPicker
          kind="cloth"
          label="Table cloth"
          value={value.cloth ?? 'blue'}
          onChange={(cloth) => onChange({ ...value, cloth: cloth as Cloth })}
        />
      )}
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
