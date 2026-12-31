// Hand-built one-color icons. 24×24 grid, 1.75 stroke, round joins, currentColor.
import type { ReactNode, SVGProps } from 'react';

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children'> & { size?: number; title?: string };

function Icon({ size = 20, title, children, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      focusable="false"
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

export const IconCheck = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12.5l4.2 4.2L19 7" />
  </Icon>
);

export const IconClose = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </Icon>
);

export const IconPlus = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 5v14M5 12h14" />
  </Icon>
);

export const IconMinus = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5 12h14" />
  </Icon>
);

export const IconChevronDown = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6.5 9.5L12 15l5.5-5.5" />
  </Icon>
);

export const IconChevronRight = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9.5 6.5L15 12l-5.5 5.5" />
  </Icon>
);

export const IconChevronLeft = (p: IconProps) => (
  <Icon {...p}>
    <path d="M14.5 6.5L9 12l5.5 5.5" />
  </Icon>
);

export const IconSearch = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="10.5" cy="10.5" r="5.75" />
    <path d="M15 15l4.5 4.5" />
  </Icon>
);

export const IconUser = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="8.5" r="3.75" />
    <path d="M4.75 19.5c1.2-3.4 4-5 7.25-5s6.05 1.6 7.25 5" />
  </Icon>
);

export const IconUsers = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="9" cy="9" r="3.25" />
    <path d="M3.5 19c.9-3 3-4.5 5.5-4.5s4.6 1.5 5.5 4.5" />
    <path d="M15.5 5.9a3.25 3.25 0 010 6.2M17.5 14.8c1.4.6 2.4 2 3 4.2" />
  </Icon>
);

export const IconUserPlus = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="10" cy="8.5" r="3.5" />
    <path d="M3.5 19.5c1.1-3.2 3.6-4.8 6.5-4.8 1.3 0 2.5.3 3.5.9" />
    <path d="M18 13.5v6M15 16.5h6" />
  </Icon>
);

/** Gear drawn as a ring with eight square teeth. */
export const IconSettings = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.55 1.55M7.55 16.45L6 18M18 18l-1.55-1.55M7.55 7.55L6 6" />
    <circle cx="12" cy="12" r="6.3" />
  </Icon>
);

export const IconLogOut = (p: IconProps) => (
  <Icon {...p}>
    <path d="M14 4.5H7a1.5 1.5 0 00-1.5 1.5v12A1.5 1.5 0 007 19.5h7" />
    <path d="M11 12h9M17 8.5l3.5 3.5-3.5 3.5" />
  </Icon>
);

export const IconCopy = (p: IconProps) => (
  <Icon {...p}>
    <rect x="8.5" y="8.5" width="11" height="11" rx="2" />
    <path d="M15.5 5.5V5A1.5 1.5 0 0014 3.5H6A1.5 1.5 0 004.5 5v8A1.5 1.5 0 006 14.5h.5" />
  </Icon>
);

export const IconLink = (p: IconProps) => (
  <Icon {...p}>
    <path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" />
    <path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" />
  </Icon>
);

export const IconMail = (p: IconProps) => (
  <Icon {...p}>
    <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
    <path d="M4.5 7l7.5 6 7.5-6" />
  </Icon>
);

export const IconSend = (p: IconProps) => (
  <Icon {...p}>
    <path d="M20 4L9.5 14.5M20 4l-6.5 16-4-5.5L4 10.5 20 4z" />
  </Icon>
);

export const IconPlay = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 5.5v13l10.5-6.5L8 5.5z" />
  </Icon>
);

/** A cue ball with its spin dot. */
export const IconCueBall = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="13.5" cy="10.5" r="1.25" fill="currentColor" stroke="none" />
  </Icon>
);

/** Cue stick striking a ball: practice. */
export const IconCue = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="17" cy="7" r="3" />
    <path d="M3.5 20.5l9.2-9.2" />
    <path d="M12.7 11.3l1.2-1.2" strokeWidth={2.6} />
  </Icon>
);

/** Bot: a ball with two eyes. */
export const IconBot = (p: IconProps) => (
  <Icon {...p}>
    <rect x="4.5" y="7.5" width="15" height="11" rx="3" />
    <path d="M12 7.5V4.5M10 4.5h4" />
    <circle cx="9.25" cy="13" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="14.75" cy="13" r="1.1" fill="currentColor" stroke="none" />
  </Icon>
);

export const IconTrophy = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7.5 4.5h9v4a4.5 4.5 0 01-9 0v-4z" />
    <path d="M7.5 6.5H5a2.5 2.5 0 002.7 3.4M16.5 6.5H19a2.5 2.5 0 01-2.7 3.4" />
    <path d="M12 13v3.5M8.5 19.5h7M9.5 19.5l.5-3h4l.5 3" />
  </Icon>
);

export const IconBell = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6.5 16.5V11a5.5 5.5 0 0111 0v5.5l1.5 1.5H5l1.5-1.5z" />
    <path d="M10 20.5h4" />
  </Icon>
);

export const IconTrash = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 7h15M9.5 7V5a1 1 0 011-1h3a1 1 0 011 1v2" />
    <path d="M6.5 7l.8 11.6A1.5 1.5 0 008.8 20h6.4a1.5 1.5 0 001.5-1.4L17.5 7" />
  </Icon>
);

export const IconVolume = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z" />
    <path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11" />
  </Icon>
);

export const IconCamera = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
  </Icon>
);

export const IconArrowLeft = (p: IconProps) => (
  <Icon {...p}>
    <path d="M19 12H5M10.5 6.5L5 12l5.5 5.5" />
  </Icon>
);

export const IconInfo = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5.5M12 7.75v.01" />
  </Icon>
);

export const IconAlert = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 4l9 15.5H3L12 4z" />
    <path d="M12 10v4.5M12 17.25v.01" />
  </Icon>
);

export const IconRefresh = (p: IconProps) => (
  <Icon {...p}>
    <path d="M19.5 12a7.5 7.5 0 11-2.2-5.3" />
    <path d="M19.5 4.5v4h-4" />
  </Icon>
);

export const IconMore = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="6" cy="12" r="1.1" fill="currentColor" />
    <circle cx="12" cy="12" r="1.1" fill="currentColor" />
    <circle cx="18" cy="12" r="1.1" fill="currentColor" />
  </Icon>
);

export const IconHome = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4.5 10.5L12 4.5l7.5 6V19a1 1 0 01-1 1h-4.25v-5.5h-4.5V20H5.5a1 1 0 01-1-1v-8.5z" />
  </Icon>
);

/** 8-ball rack triangle: used for "Play online". */
export const IconRack = (p: IconProps) => (
  <Icon {...p}>
    <path d="M12 4.5l8.5 14.5h-17L12 4.5z" />
    <circle cx="12" cy="14.5" r="2.25" />
  </Icon>
);

export const IconHash = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9.5 4.5l-2 15M16.5 4.5l-2 15M5 9h15M4 15h15" />
  </Icon>
);
