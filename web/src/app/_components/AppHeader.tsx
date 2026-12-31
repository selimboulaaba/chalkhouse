'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Suspense } from 'react';
import { Avatar, IconHome, IconLogOut, IconSettings, IconUsers, LinkButton, Logo, Menu, cx } from '@/ui';
import { displayName, useSession } from '@/lib/session';
import styles from './site.module.css';

const NAV = [
  { href: '/home', label: 'Home', icon: <IconHome size={18} /> },
  { href: '/friends', label: 'Friends', icon: <IconUsers size={18} /> },
  { href: '/settings', label: 'Settings', icon: <IconSettings size={18} /> },
];

export function AppHeader() {
  const user = useSession((s) => s.user);
  const signedIn = !!user?.username;
  return (
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <Link href={signedIn ? '/home' : '/'} className={styles.brand} aria-label="Chalkhouse home">
          <Logo height={26} className={styles.brandFull} title="Chalkhouse" />
          <Logo variant="mark" height={28} className={styles.brandMark} title="Chalkhouse" />
        </Link>
        {/* The nav reads the URL, so it streams in after the static shell. */}
        <Suspense fallback={null}>
          <HeaderNav />
        </Suspense>
      </div>
    </header>
  );
}

function HeaderNav() {
  const pathname = usePathname();
  const router = useRouter();
  const user = useSession((s) => s.user);
  const loading = useSession((s) => s.loading);
  const logout = useSession((s) => s.logout);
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
                  {n.icon}
                  <span className={styles.navLabel}>{n.label}</span>
                </Link>
              );
            })}
          </nav>
        ) : null}

        <div className={styles.headerEnd}>
          {signedIn && user ? (
            <Menu
              aria-label="Account"
              items={[
                { type: 'label', label: user.email },
                { label: 'Settings', icon: <IconSettings size={16} />, href: '/settings' },
                { type: 'separator' },
                {
                  label: 'Sign out',
                  icon: <IconLogOut size={16} />,
                  tone: 'danger',
                  onSelect: async () => {
                    await logout();
                    router.replace('/');
                  },
                },
              ]}
              trigger={(p) => (
                <button type="button" className={styles.account} {...p} aria-label={`Account: ${displayName(user)}`}>
                  <Avatar avatar={user.avatar} name={user.username} size={32} decorative />
                  <span className={styles.accountName}>{displayName(user)}</span>
                </button>
              )}
            />
          ) : !loading && !user && pathname !== '/login' ? (
            <LinkButton href="/login" variant="secondary" size="sm">
              Sign in
            </LinkButton>
          ) : null}
        </div>
    </>
  );
}
