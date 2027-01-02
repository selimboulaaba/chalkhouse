'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense } from 'react';
import { Avatar, IconButton, IconHome, IconMoon, IconSettings, IconShop, IconSun, IconUsers, LinkButton, Logo, cx } from '@/ui';
import { useSession } from '@/lib/session';
import { useSettings } from '@/lib/settings';
import { resolveTheme } from '@/lib/theme';
import { Wallet } from './Wallet';
import styles from './site.module.css';

/**
 * Every page has one button, here and nowhere else in the header. Signing out is in Settings.
 * In order of use: a game, who to play it with, then your things (the shop sells what the profile wears), and settings last.
 */
const NAV = [
  { href: '/home', label: 'Play', icon: <IconHome size={22} /> },
  { href: '/friends', label: 'Friends', icon: <IconUsers size={22} /> },
  { href: '/shop', label: 'Shop', icon: <IconShop size={22} /> },
  { href: '/profile', label: 'Profile', icon: null },
  { href: '/settings', label: 'Settings', icon: <IconSettings size={22} /> },
];

/** Signed out: a bar on top. Signed in: a rail on the left, or a tab bar at the bottom of a phone. */
export function AppHeader() {
  const user = useSession((s) => s.user);
  const signedIn = !!user?.username;
  return (
    <header className={cx(styles.header, signedIn && styles.rail)} data-header data-rail={signedIn || undefined}>
      <Link href={signedIn ? '/home' : '/'} className={styles.brand} aria-label="Chalkhouse home">
        <Logo height={30} className={styles.brandFull} />
        <Logo variant="mark" height={46} className={styles.brandMark} />
      </Link>
      {/* The nav reads the URL, so it streams in after the static shell. */}
      <Suspense fallback={null}>
        <HeaderNav />
      </Suspense>
    </header>
  );
}

/** Light or dark, one click. Both icons are drawn and CSS shows the right one, so it is correct before React loads. */
function ThemeButton() {
  const flip = () => {
    const s = useSettings.getState();
    s.update({ theme: resolveTheme(s.theme) === 'dark' ? 'light' : 'dark' });
  };
  return (
    <IconButton
      label="Switch between light and dark"
      onClick={flip}
      icon={
        <>
          <IconSun size={20} className={styles.sun} />
          <IconMoon size={20} className={styles.moon} />
        </>
      }
    />
  );
}

function HeaderNav() {
  const pathname = usePathname();
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);
  const signedIn = !!user?.username;

  return (
    <>
      {signedIn && user ? (
        <nav className={styles.nav} aria-label="Main">
          {NAV.map((n) => {
            const active = pathname === n.href || pathname.startsWith(`${n.href}/`);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={cx(styles.navLink, active && styles.navActive)}
                aria-current={active ? 'page' : undefined}
              >
                <span className={styles.navBall}>
                  {/* The player's ball, without the hat: a hat pushes the ball off the middle of the button. */}
                  {n.icon ?? <Avatar avatar={{ ...user.avatar, hat: 'none' }} name={user.username} size={26} decorative className={styles.navAvatar} />}
                </span>
                {n.label}
              </Link>
            );
          })}
        </nav>
      ) : null}

      <div className={styles.headerEnd}>
        <ThemeButton />
        {/* Not before the name is picked: one thing at a time. */}
        {user && !user.username ? null : <Wallet link={!signedIn} active={pathname === '/shop'} />}
        {!loading && !user && pathname !== '/login' ? <LinkButton href="/login">Sign in</LinkButton> : null}
      </div>
    </>
  );
}
