// Sabotage items, chips and cosmetics as flat drawings, same hand as the hats in Avatar.tsx.
import type { ReactNode } from 'react';
import type { SabotageId } from '@/lib/economy';
import type { Cue } from '@/lib/types';

const INK = '#141416';
const line = { stroke: INK, strokeWidth: 1.7, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

const ART: Record<SabotageId, ReactNode> = {
  tv: (
    <>
      <path d="M17 4.5l7 8 8-7.5" fill="none" stroke="#E0A81C" strokeWidth="2.4" />
      <path d="M12 38.5l-2 5M36 38.5l2 5" fill="none" strokeWidth="3" />
      <rect x="4" y="12.5" width="40" height="27" rx="4" fill="#8A5A36" />
      <rect x="8" y="16.5" width="24" height="19" rx="5" fill="#7CC4F5" />
      <path d="M12 22c3-3 6-3.4 9-3.4" fill="none" stroke="#F5F5F6" strokeWidth="2" />
      <circle cx="38" cy="21" r="2.4" fill="#E2B33C" />
      <circle cx="38" cy="28" r="2.4" fill="#F5F5F6" />
      <path d="M36 34h4" fill="none" />
    </>
  ),
  spit: (
    <>
      <path d="M4 34c0-4 6-6 10-5 2-4 10-5 14-2 5-2 16 1 16 7 0 6-10 9-20 9S4 40 4 34z" fill="#7CC4F5" />
      <path d="M24 5c5 7 7.5 10 7.5 14a7.5 7.5 0 01-15 0c0-4 2.5-7 7.5-14z" fill="#C5DDF6" />
      <path d="M20.5 19.5c0 2 1.2 3.5 3 4" fill="none" stroke="#fff" />
      <ellipse cx="15" cy="34.5" rx="4" ry="1.6" fill="#F5F5F6" stroke="none" />
      <circle cx="38.5" cy="24" r="2" fill="#C5DDF6" />
    </>
  ),
  gum: (
    <>
      <path d="M6 36c1-6 6-5 8-10 2-6 8-11 14-9 5 1.6 5 7 9 9 5 2.5 7 7 4 11-3 5-10 3-14 5-5 2.5-9 1-12-1-4-1.5-9.5 0-9-5z" fill="#E78FB0" />
      <path d="M17 29c1.5-5 5-8 9-7.5" fill="none" stroke="#F9D3E0" strokeWidth="2.4" />
      <path d="M20 37.5c4 1 6-1.5 10-1.5" fill="none" opacity="0.5" />
      <path d="M31 6l10 4.5-3 6.5-10-4.5z" fill="#F5F5F6" />
      <path d="M33.5 7l-3 6.6" fill="none" stroke="#B8322B" strokeWidth="2.4" />
    </>
  ),
  chicken: (
    <>
      <path d="M20 35l-3 8.5h-5M29 35l3 8.5h5" fill="none" stroke="#D9682B" strokeWidth="2.8" />
      <path d="M17 11c0-5 3-7.5 7-7.5S31 6.5 31 11c0 6 6 11 6 18 0 5.5-5 8.5-13 8.5S11 34.5 11 29c0-7 6-12 6-18z" fill="#E2B33C" />
      <path d="M19 5c-1-3 1.5-4 3-2 1-2.5 4-2.5 4.5 0 2-1.5 4 0 2.5 2.8-3-1.8-7-1.8-10-.8z" fill="#B8322B" />
      <path d="M21 12.5l3-1.5 3 1.5-3 4.5z" fill="#D9682B" />
      <circle cx="20.5" cy="9.5" r="1.2" fill={INK} stroke="none" />
      <circle cx="27.5" cy="9.5" r="1.2" fill={INK} stroke="none" />
      <path d="M14 25c-4 0-7 2.5-8 6 4 .8 7 0 9-2M34 25c4 0 7 2.5 8 6-4 .8-7 0-9-2" fill="#C9912A" />
    </>
  ),
  beer: (
    <>
      <path d="M5 40c3-4 13-3 18-2.5 7 .5 18-2 20 2 1.5 3.5-8 5-18 5S2 44 5 40z" fill="#E2B33C" />
      <g transform="rotate(24 24 22)">
        <path d="M33 16h4.5a4 4 0 014 4v6a4 4 0 01-4 4H33" fill="none" stroke="#C5DDF6" strokeWidth="3.4" />
        <path d="M13 11h20v24a2 2 0 01-2 2H15a2 2 0 01-2-2z" fill="#D99A2B" />
        <path d="M18.5 19v12M23 19v12M27.5 19v12" fill="none" opacity="0.35" />
        <path d="M11.5 12c-1-4 3-6 5.5-4 1-3 6-3.5 7.5-1 3-1.5 6 0 6 2 3 .3 4 3 2.5 5-2 2-4 .5-5.5 1-1.5 2-4 1.5-5 0-2 1.5-4 1-5 0-2 .8-5 0-6-3z" fill="#F5F5F6" />
      </g>
    </>
  ),
  soap: (
    <>
      <path d="M20 4.5h9M24 4.5V10" fill="none" stroke="#F5F5F6" strokeWidth="3" />
      <path d="M19 10h10v4c6 2 8 5 8 10v16a3 3 0 01-3 3H14a3 3 0 01-3-3V24c0-5 2-8 8-10z" fill="#3E9A6A" />
      <rect x="15" y="23" width="18" height="12" rx="2" fill="#F5F5F6" />
      <path d="M24 25.3c2 2.4 2.7 3.3 2.7 4.7a2.7 2.7 0 01-5.4 0c0-1.4.7-2.3 2.7-4.7z" fill="#7CC4F5" strokeWidth="1.2" />
      <circle cx="41" cy="12" r="3.6" fill="#C5DDF6" />
      <circle cx="35.5" cy="5.5" r="2" fill="#C5DDF6" />
      <circle cx="7.5" cy="17" r="2.6" fill="#C5DDF6" />
    </>
  ),
  magnet: (
    <>
      <path d="M7 24V13h11v11a6 6 0 0012 0V13h11v11a17 17 0 01-34 0z" fill="#B8322B" />
      <path d="M7 13h11v7H7zM30 13h11v7H30z" fill="#F5F5F6" />
      <path d="M12.5 3v5M5 5.5l2 3.5M35.5 3v5M43 5.5L41 9" fill="none" stroke="#E2B33C" strokeWidth="2.2" />
      <path d="M12.5 27a12 12 0 007 8.5" fill="none" stroke="#E58A80" strokeWidth="2" />
    </>
  ),
  smoke: (
    <>
      <path d="M27 17c-4-1-6-4-4-7 1-3 5-3 6-1.5C30 5 36 4 38 7c4-.5 6.5 3 4.5 6 2 3-1 6-4 5.5-2 2.5-6 2-7 .5-1.5 0-3.5-.5-4.5-2z" fill="#A9B4C4" />
      <path d="M22 17.5l4-4" fill="none" stroke="#E0A81C" strokeWidth="2.6" />
      <path d="M15.5 18l6-3.5 4 6.5-6 3.5z" fill="#5D6675" />
      <circle cx="19" cy="31" r="13" fill="#34445C" />
      <path d="M10.5 29a9 9 0 016-6.5" fill="none" stroke="#7CC4F5" strokeWidth="2.2" />
    </>
  ),
  airhorn: (
    <>
      <path d="M14 21l22-9v18l-22-7z" fill="#E2B33C" transform="translate(0 -3)" />
      <ellipse cx="36.5" cy="18" rx="3" ry="9.5" fill="#F5F5F6" />
      <path d="M9 14h8v8H9z" fill="#5D6675" />
      <rect x="6" y="22" width="14" height="22" rx="3" fill="#B8322B" />
      <path d="M6 29h14v7H6z" fill="#F5F5F6" />
      <path d="M42 11l3-2M43 18h3.5M42 25l3 2" fill="none" stroke="#7CC4F5" strokeWidth="2.2" />
    </>
  ),
  flash: (
    <>
      <path d="M17 10l2.5-4h9L31 10" fill="#5D6675" />
      <rect x="4" y="12" width="40" height="27" rx="4" transform="translate(0 2)" fill="#34445C" />
      <path d="M4 24h40v6H4z" fill="#8A5A36" />
      <circle cx="24" cy="28" r="9.5" fill="#F5F5F6" />
      <circle cx="24" cy="28" r="6" fill="#1D4E8F" />
      <path d="M20.5 26.5a4 4 0 013-2.5" fill="none" stroke="#C5DDF6" strokeWidth="2" />
      <path d="M38.5 3l1.6 4.4L44.5 9l-4.4 1.6-1.6 4.4-1.6-4.4L32.5 9l4.4-1.6z" fill="#E2B33C" />
    </>
  ),
  blackout: (
    <>
      <path d="M24 2v8" fill="none" stroke="#E0A81C" strokeWidth="2.6" />
      <path d="M19 10h10l12 15H7z" fill="#2F6B4C" />
      <path d="M7 25h34v3.5H7z" fill="#E0A81C" />
      <path d="M17.5 28.5a6.5 6.5 0 0013 0z" fill="#5D6675" />
      <path d="M11 34l26 10M37 34L11 44" fill="none" stroke="#EC7B70" strokeWidth="3.2" />
    </>
  ),
  butter: (
    <>
      <path d="M3 36h42l-3 6H6z" fill="#F5F5F6" />
      <path d="M8 23l7-7h26v13l-7 7H8z" fill="#E2B33C" />
      <path d="M8 23h26v13H8z" fill="#F0CF6A" />
      <path d="M34 23l7-7" fill="none" />
      <path d="M8 23l7-7h9l-7 7v6c0 3-4.5 3-4.5 0v-2C12.5 25 8 26 8 23z" fill="#F9E7A8" />
      <path d="M31 6.5l10 4" fill="none" stroke="#7CC4F5" strokeWidth="2.2" />
    </>
  ),
  towel: (
    <>
      <path d="M4 9h40" fill="none" stroke="#E0A81C" strokeWidth="3.6" />
      <path d="M12 7.5c0-2 1.5-3 3-3h18c1.5 0 3 1 3 3V41l-4-2-4 2.5-4-2.5-4 2.5-4-2.5-4 2-4-1.5z" fill="#F5F5F6" />
      <path d="M12 28h24M12 32.5h24" fill="none" stroke="#1D4E8F" strokeWidth="2.6" />
      <path d="M18.5 12v11M29 13v7" fill="none" opacity="0.25" />
    </>
  ),
  bouncer: (
    <>
      <path d="M5 44c0-10 6-15 19-15s19 5 19 15z" fill="#22262E" />
      <path d="M18 30l6 8 6-8" fill="#F5F5F6" />
      <path d="M22.5 34l1.5-1 1.5 1 1 9h-5z" fill="#B8322B" />
      <path d="M15 14c0-7 4-10.5 9-10.5S33 7 33 14v6c0 6-4 10.5-9 10.5S15 26 15 20z" fill="#C98F66" />
      <path d="M13.5 15h21l-1 5h-7l-1.5-3h-2l-1.5 3h-7z" fill={INK} />
      <path d="M20 25.5h8" fill="none" />
    </>
  ),
};

export function ItemIcon({ id, size = 32, className }: { id: SabotageId; size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      <g {...line}>{ART[id]}</g>
    </svg>
  );
}

/** A clay betting chip: the currency. */
export function ChipIcon({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="11" fill="#B8322B" />
      <circle cx="12" cy="12" r="8.75" fill="none" stroke="#F5F5F6" strokeWidth="4" strokeDasharray="4.2 4.963" />
      <circle cx="12" cy="12" r="6" fill="#F5F5F6" />
      <path d="M12 8.2l1.1 2.6 2.7.300-2 1.9.6 2.7-2.4-1.4-2.4 1.4.6-2.7-2-1.9 2.7-.3z" fill="#B8322B" />
    </svg>
  );
}

const CUES: Record<Cue, { butt: string; wrap: string; shaft: string; ring: string }> = {
  walnut: { butt: '#6B4226', wrap: '#2A190E', shaft: '#DDBD8B', ring: '#E0A81C' },
  ebony: { butt: '#1E1B1E', wrap: '#4A4348', shaft: '#DDBD8B', ring: '#F5F5F6' },
  maple: { butt: '#D29A56', wrap: '#7A5230', shaft: '#EBD3A6', ring: '#7A5230' },
  bamboo: { butt: '#A8A04E', wrap: '#6E6A2C', shaft: '#D6CD85', ring: '#6E6A2C' },
  cherry: { butt: '#9E2230', wrap: '#3A0E14', shaft: '#E3B58C', ring: '#E2B33C' },
  carbon: { butt: '#2B2F36', wrap: '#14161A', shaft: '#3A3F48', ring: '#7CC4F5' },
  ice: { butt: '#8FD3F0', wrap: '#D9F3FC', shaft: '#C9ECFA', ring: '#FFFFFF' },
  neon: { butt: '#E83FA0', wrap: '#1B1140', shaft: '#39F0C8', ring: '#F6F24B' },
  gold: { butt: '#D9A62E', wrap: '#9A7628', shaft: '#F0CF6A', ring: '#FFF3C4' },
};

/** A cue, butt on the left: whole (about 13:1), or only the butt (6:1) for small spots. */
export function CueArt({ cue, butt, className }: { cue: Cue; butt?: boolean; className?: string }) {
  const c = CUES[cue] ?? CUES.walnut;
  return (
    <svg viewBox={butt ? '0 0 114 18' : '0 0 240 18'} className={className} aria-hidden="true" focusable="false">
      <g stroke={INK} strokeWidth="1.2" strokeLinejoin="round">
        <path d="M106 4.4L228 6.6v4.8L106 13.6z" fill={c.shaft} />
        <path d="M5 2.5a2.5 2.5 0 00-2.5 2.5v8A2.5 2.5 0 005 15.5l101-1.9V4.4z" fill={c.butt} />
        <path d="M24 2.8l40 .8v10.8l-40 .8z" fill={c.wrap} />
        <path d="M100 4.3l7 .1v9.2l-7 .1zM18 2.7l6 .1v12.4l-6 .1z" fill={c.ring} />
        <path d="M225 6.5l8 .2v4.6l-8 .2z" fill="#F5F5F6" />
        <path d="M233 6.7h2.5a1.5 1.5 0 011.5 1.5v1.6a1.5 1.5 0 01-1.5 1.5H233z" fill="#1D4E8F" />
      </g>
      {cue === 'bamboo' ? <path d="M78 3.7v10.6M132 4.9v8.2M164 5.5v7M196 6v6" stroke="#6E6A2C" strokeWidth="2" /> : null}
      {cue === 'carbon' ? (
        <path d="M66 14l8-10M74 14l8-10M82 14l8-10M90 13.5l8-9" stroke="#5D6675" strokeWidth="1.2" />
      ) : null}
      <path d="M68 6.2l30 .4M110 6.7l112 1.2" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" opacity="0.45" />
    </svg>
  );
}

/** The table from above, in a cloth color. */
export function ClothArt({ color, className }: { color: string; className?: string }) {
  const pockets = [
    [9, 9], [60, 7], [111, 9], [9, 57], [60, 59], [111, 57],
  ];
  return (
    <svg viewBox="0 0 120 66" className={className} aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="118" height="64" rx="7" fill="#5E3B25" stroke={INK} strokeWidth="1.5" />
      <rect x="8" y="8" width="104" height="50" rx="2" fill={color} />
      <path d="M8 8h104l-4 4H12z" fill="#000" opacity="0.25" />
      <ellipse cx="60" cy="33" rx="42" ry="19" fill="#fff" opacity="0.08" />
      {pockets.map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="4.2" fill="#06101F" stroke="#E0A81C" strokeWidth="1" />
      ))}
      <circle cx="32" cy="33" r="2.6" fill="#F5F5F6" />
      <circle cx="84" cy="33" r="2.6" fill="#E2B33C" />
      <circle cx="89" cy="30.2" r="2.6" fill="#B8322B" />
      <circle cx="89" cy="35.8" r="2.6" fill="#1B1B1F" />
    </svg>
  );
}
