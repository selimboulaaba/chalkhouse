'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { Avatar, IconButton, IconHome, IconLogOut, IconMoon, IconSettings, IconShop, IconSun, IconUser, IconUsers, LinkButton, Logo, Menu, cx } from '@/ui';
import { displayName, useSession } from '@/lib/session';
import { useProfile } from '@/lib/profile';
import { useSettings } from '@/lib/settings';
import { resolveTheme } from '@/lib/theme';
import { Wallet } from './Wallet';
import styles from './site.module.css';

const NAV = [
  { href: '/home', label: 'Play', icon: <IconHome size={22} /> },
  { href: '/shop', label: 'Shop', icon: <IconShop size={22} /> },
  { href: '/friends', label: 'Friends', icon: <IconUsers size={22} /> },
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
  const router = useRouter();
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);
  const logout = useSession((s) => s.logout);
  const level = useProfile((s) => s.profile?.level);
  const signedIn = !!user?.username;

  return (
    <>
      {signedIn ? (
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
                <span className={styles.navBall}>{n.icon}</span>
                {n.label}
              </Link>
            );
          })}
        </nav>
      ) : null}

      <div className={styles.headerEnd}>
        <ThemeButton />
        {/* Not before the name is picked: one thing at a time. */}
        {user && !user.username ? null : <Wallet active={pathname === '/shop'} />}
        {signedIn && user ? (
          <Menu
            aria-label="Account"
            items={[
              { type: 'label', label: level ? `${user.email}, level ${level}` : user.email },
              { label: 'Profile', icon: <IconUser size={18} />, href: '/profile' },
              { label: 'Settings', icon: <IconSettings size={18} />, href: '/settings' },
              { type: 'separator' },
              {
                label: 'Sign out',
                icon: <IconLogOut size={18} />,
                tone: 'danger',
                onSelect: async () => {
                  await logout();
                  router.replace('/');
                },
              },
            ]}
            trigger={(p) => (
              <button type="button" className={cx(styles.account, pathname === '/profile' && styles.accountActive)} {...p} aria-label={`Account: ${displayName(user)}`}>
                <Avatar avatar={user.avatar} name={user.username} size={48} decorative />
              </button>
            )}
          />
        ) : !loading && !user && pathname !== '/login' ? (
          <LinkButton href="/login">Sign in</LinkButton>
        ) : null}
      </div>
    </>
  );
}
