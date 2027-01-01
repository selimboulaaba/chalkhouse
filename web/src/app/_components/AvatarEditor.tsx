'use client';

import { useEffect, useEffectEvent, useId } from 'react';
import { AVATAR_COLORS, Avatar, ColorSwatchPicker, Tabs, cx } from '@/ui';
import { randomStarter, resolveCharacter, resolveClothes } from '@/lib/characters';
import { CLOTHES, CLOTHES_LABEL, cosmeticById, isGarment } from '@/lib/economy';
import { useSession } from '@/lib/session';
import type { Avatar as AvatarData, Cloth, Cue } from '@/lib/types';
import { isDyeable, putOn } from '@/lib/dyes';
import { CosmeticPicker } from './CosmeticPicker';
import { DyePicker } from './DyePicker';
import { LookPreview } from './LookPreview';
import styles from './auth.module.css';

/** `compact`: on a phone, a small player that stays on top while you scroll through the looks. */
export function AvatarPreview({ avatar, name, compact }: { avatar: AvatarData; name: string; compact?: boolean }) {
  const cue = cosmeticById('cue', avatar.cue)?.name ?? 'Walnut';
  const character = resolveCharacter(avatar.character, name || 'You');
  return (
    <div className={cx(styles.preview, compact && styles.compact)} aria-live="polite">
      <div className={styles.stage}>
        <LookPreview avatar={avatar} name={name || 'You'} />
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
  /** One part at a time, in tabs, instead of everything below each other. */
  tabbed?: boolean;
}

/** Character, color, clothes, cue and cloth pickers. */
export function AvatarFields({ value, onChange, freeOnly, tabbed }: AvatarFieldsProps) {
  const colorLabel = useId();
  const username = useSession((s) => s.user?.username);
  // New players start with a character of their own, which they can change here.
  const pickStarter = useEffectEvent(() => onChange({ ...value, character: randomStarter() }));
  const missing = !username && !value.character;
  useEffect(() => {
    if (missing) pickStarter();
  }, [missing]);
  const character = resolveCharacter(value.character, username ?? 'You');
  const clothes = resolveClothes(value, character);
  const person = (
    <>
      <CosmeticPicker
        kind="character"
        label="Character"
        hideLabel={tabbed}
        value={missing ? '' : character.id}
        onChange={(id) => onChange({ ...value, ...putOn(value, 'character', id) })}
        freeOnly={freeOnly}
      />
      <div className={styles.group}>
        <span className={styles.groupLabel} id={colorLabel}>
          Your color
        </span>
        <span className={styles.groupHint}>For your ball, and for clothes that come in your color. Dye each piece on its own under Clothes.</span>
        <ColorSwatchPicker
          aria-labelledby={colorLabel}
          swatches={AVATAR_COLORS}
          value={value.color}
          onChange={(color) => onChange({ ...value, color })}
        />
      </div>
    </>
  );
  const wardrobe = (
    <Tabs
      size="sm"
      aria-label="Clothes"
      items={CLOTHES.map((kind) => ({
        value: kind,
        label: CLOTHES_LABEL[kind],
        content: (
          <>
            <CosmeticPicker
              kind={kind}
              label={CLOTHES_LABEL[kind]}
              hideLabel
              value={isGarment(kind) ? clothes[kind] : (value[kind] ?? 'none')}
              // Picking what you already wear keeps its color.
              onChange={(id) => onChange({ ...value, ...(isGarment(kind) && clothes[kind] === id ? { [kind]: id } : putOn(value, kind, id)) })}
              freeOnly={freeOnly}
            />
            {isDyeable(kind) ? (
              <DyePicker
                kind={kind}
                id={isGarment(kind) ? clothes[kind] : value.hat}
                value={value[`${kind}_color`]}
                playerColor={value.color}
                onChange={(color) => onChange({ ...value, [`${kind}_color`]: color })}
              />
            ) : null}
          </>
        ),
      }))}
    />
  );
  const table = (
    <>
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

  if (tabbed) {
    return (
      <Tabs
        aria-label="Your look"
        items={[
          { value: 'character', label: 'Character', content: <div className={styles.fields}>{person}</div> },
          { value: 'clothes', label: 'Clothes', content: wardrobe },
          { value: 'table', label: 'Table', content: <div className={styles.fields}>{table}</div> },
        ]}
      />
    );
  }
  return (
    <>
      {person}
      <div className={styles.group}>
        <span className={styles.groupLabel}>Clothes</span>
        {wardrobe}
      </div>
      {table}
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
