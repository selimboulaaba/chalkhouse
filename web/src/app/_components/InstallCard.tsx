'use client';

import { useId, useState } from 'react';
import { Button, Dialog, IconDownload, Panel, cx } from '@/ui';
import { useInstall } from '@/lib/install';
import styles from './install.module.css';

const STEPS = {
  ios: [
    'Tap the Share button. If you don’t see it, tap the three dots first.',
    'Scroll down and tap Add to Home Screen.',
    'Tap Add. Open Chalkhouse from your home screen and sign in once more.',
  ],
  mac: ['Open the File menu at the top of the screen.', 'Choose Add to Dock.', 'Click Add. Chalkhouse is now in your Dock.'],
};

/** Offers to install the app. Draws nothing where the browser can't, or when it's already running as one. */
export function InstallCard({ dismissable, className }: { dismissable?: boolean; className?: string }) {
  const id = useId();
  const way = useInstall((s) => s.way);
  const dismissed = useInstall((s) => s.dismissed);
  const dismiss = useInstall((s) => s.dismiss);
  const install = useInstall((s) => s.install);
  const [help, setHelp] = useState(false);

  if (!way || (dismissable && dismissed)) return null;

  return (
    <Panel aria-labelledby={id} className={cx(styles.card, className)}>
      <div className={styles.text}>
        <h2 id={id} className={styles.title}>
          Install the app
        </h2>
        <p className={styles.lede}>Open Chalkhouse from its own icon, in its own window. It&rsquo;s free and takes a few seconds.</p>
      </div>
      <div className={styles.actions}>
        {dismissable ? (
          <Button variant="ghost" onClick={dismiss}>
            Not now
          </Button>
        ) : null}
        <Button icon={<IconDownload size={18} />} onClick={() => (way === 'prompt' ? void install() : setHelp(true))}>
          {way === 'prompt' ? 'Install' : 'Show me how'}
        </Button>
      </div>
      {way !== 'prompt' ? (
        <Dialog open={help} onClose={() => setHelp(false)} title="Install the app" size="sm">
          <ol className={styles.steps}>
            {STEPS[way].map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Dialog>
      ) : null}
    </Panel>
  );
}
