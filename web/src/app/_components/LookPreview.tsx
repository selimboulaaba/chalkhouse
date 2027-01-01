'use client';

import dynamic from 'next/dynamic';
import Image from 'next/image';
import { characterPortrait, resolveCharacter } from '@/lib/characters';
import type { Avatar } from '@/lib/types';
import styles from './look.module.css';

const LookCanvas = dynamic(() => import('./LookCanvas'), { ssr: false });

/** The player as they look in the hall, in 3D. Drag to turn them around. */
export function LookPreview({ avatar, name }: { avatar: Avatar; name: string }) {
  const character = resolveCharacter(avatar.character, name);
  return (
    <div className={styles.look} role="img" aria-label={`Your player: ${character.label}`}>
      <LookCanvas
        avatar={avatar}
        character={character}
        fallback={<Image src={characterPortrait(character.id)} alt="" width={288} height={336} unoptimized className={styles.portrait} />}
      />
    </div>
  );
}
