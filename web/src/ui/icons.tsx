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

export const IconChevronDown = (p: IconProps) => (
  <Icon {...p}>
    <path d="M6.5 9.5L12 15l5.5-5.5" />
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
    <circle cx="12" cy="8.5" r="3.5" />
    <path d="M5.5 19.5c1.1-3.2 3.6-4.8 6.5-4.8s5.4 1.6 6.5 4.8" />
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

export const IconSun = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="4.2" />
    <path d="M12 2.8v2M12 19.2v2M21.2 12h-2M4.8 12h-2M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4 1.4M18.5 18.5l-1.4-1.4M6.9 6.9L5.5 5.5" />
  </Icon>
);

export const IconMoon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M20 14.2A8.3 8.3 0 119.8 4a6.6 6.6 0 0010.2 10.2z" />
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

/** Cue stick striking a ball: practice. */
export const IconCue = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="17" cy="7" r="3" />
    <path d="M3.5 20.5l9.2-9.2" />
    <path d="M12.7 11.3l1.2-1.2" strokeWidth={2.6} />
  </Icon>
);

export const IconTrophy = (p: IconProps) => (
  <Icon {...p}>
    <path d="M7.5 4.5h9v4a4.5 4.5 0 01-9 0v-4z" />
    <path d="M7.5 6.5H5a2.5 2.5 0 002.7 3.4M16.5 6.5H19a2.5 2.5 0 01-2.7 3.4" />
    <path d="M12 13v3.5M8.5 19.5h7M9.5 19.5l.5-3h4l.5 3" />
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

export const IconMic = (p: IconProps) => (
  <Icon {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0013 0M12 18v3" />
  </Icon>
);

export const IconMicOff = (p: IconProps) => (
  <Icon {...p}>
    <path d="M9 9.5V11a3 3 0 004.6 2.5M15 10.5V6a3 3 0 00-5.6-1.5" />
    <path d="M5.5 11.5a6.5 6.5 0 009.6 5.7M18.5 11.5a6.5 6.5 0 01-.9 3.3M12 18v3M4 4l16 16" />
  </Icon>
);

export const IconCamera = (p: IconProps) => (
  <Icon {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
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

export const IconLock = (p: IconProps) => (
  <Icon {...p}>
    <rect x="5.5" y="10.5" width="13" height="9.5" rx="2" />
    <path d="M8.5 10.5V8a3.5 3.5 0 017 0v2.5M12 14.5v2" />
  </Icon>
);

/** A shop bag. */
export const IconShop = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5.5 8.5h13l1 11h-15l1-11z" />
    <path d="M9 11V7a3 3 0 016 0v4" />
  </Icon>
);
