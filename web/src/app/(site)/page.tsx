import type { Metadata } from "next";
import { Avatar, Button, IconBot, IconCue, IconRack, Kbd, LinkButton, Logo } from "@/ui";
import { RackBreak } from "../_components/RackBreak";
import { LandingRedirect } from "../_components/LandingRedirect";
import styles from "../_components/landing.module.css";
import site from "../_components/site.module.css";

export const metadata: Metadata = {
  title: { absolute: "Chalkhouse: 8-ball with your friends" },
};

const FRIENDS = [
  { name: "Maya", color: "#B8322B", hat: "beanie" as const, online: true, meta: "Online" },
  { name: "Theo", color: "#2F7D4F", hat: "fedora" as const, online: true, meta: "Online" },
  { name: "Jules", color: "#E2B33C", hat: "none" as const, online: false, meta: "Last played Friday" },
];

const CONTROLS: Array<{ keys: string[]; text: string }> = [
  { keys: ["W", "A", "S", "D"], text: "Walk around the table. Hold Shift to jog." },
  { keys: ["E"], text: "Step up to the cue ball when it's your turn." },
  { keys: ["Hold", "Pull", "Release"], text: "Pull back to set power, let go to shoot." },
  { keys: ["Tab"], text: "Look down at the whole table." },
  { keys: ["Esc"], text: "Stand up and walk again." },
];

export default function LandingPage() {
  return (
    <>
      <LandingRedirect />
      <main className={styles.landing}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div className={styles.heroText}>
            <h1 id="hero-title" className={styles.heroTitle}>
              Shoot pool with your friends like you&rsquo;re in the same bar.
            </h1>
            <p className={styles.heroLede}>
              Walk up to a real table, line up your shot and play 8‑ball against a friend or the house bot. It all runs in
              your browser.
            </p>
            <div className={styles.heroActions}>
              <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
                <LinkButton href="/login" size="lg">
                  Sign in to play
                </LinkButton>
                <LinkButton href="/play/solo?mode=bot&level=medium" size="lg" variant="secondary">
                  Play the bot now
                </LinkButton>
              </div>
              <p className={styles.heroNote}>New here? Signing in with your email creates your account. The bot doesn&apos;t need one.</p>
            </div>
          </div>
          <div className={styles.heroTable}>
            <RackBreak />
          </div>
        </section>

        <section className={styles.split} aria-labelledby="friends-title">
          <div className={styles.splitText}>
            <h2 id="friends-title" className={styles.sectionTitle}>
              Your regulars, one click away
            </h2>
            <p className={styles.sectionText}>
              Add friends by username and see who&rsquo;s in the hall. Send an invite and they get a notification with an
              Accept button that drops them straight at your table. Or share a link to your table with anyone.
            </p>
          </div>
          <div className={styles.mock} aria-hidden="true">
            <div className={styles.mockPanel}>
              <p className={styles.mockTitle}>Friends</p>
              {FRIENDS.map((f) => (
                <div className={site.row} key={f.name}>
                  <Avatar avatar={{ color: f.color, hat: f.hat, cue: "walnut" }} name={f.name} size={40} online={f.online} decorative />
                  <div className={site.rowMain}>
                    <span className={site.rowTitle}>{f.name}</span>
                    <span className={site.rowMeta}>{f.meta}</span>
                  </div>
                  {f.online ? (
                    <Button size="sm" variant="secondary" tabIndex={-1}>
                      Invite
                    </Button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className={styles.mockToast}>
              <Avatar avatar={{ color: "#5B3A8C", hat: "crown", cue: "ebony" }} name="Sam" size={36} decorative />
              <div>
                <p className={styles.mockToastTitle}>Sam invited you to a game</p>
                <div className={styles.mockToastActions}>
                  <Button size="sm" tabIndex={-1}>
                    Accept
                  </Button>
                  <Button size="sm" variant="ghost" tabIndex={-1}>
                    Decline
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className={styles.controls} aria-labelledby="controls-title">
          <h2 id="controls-title" className={styles.sectionTitle}>
            Step up to the table
          </h2>
          <p className={styles.sectionText}>
            You play as yourself, walking around the hall. When it&rsquo;s your turn, step up, pick your spin and pull back
            the cue.
          </p>
          <dl className={styles.controlList}>
            {CONTROLS.map((c) => (
              <div key={c.text} className={styles.controlRow}>
                <dt className={styles.controlKeys}>
                  {c.keys.map((k) => (
                    <Kbd key={k}>{k}</Kbd>
                  ))}
                </dt>
                <dd className={styles.controlText}>{c.text}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={styles.modes} aria-labelledby="modes-title">
          <h2 id="modes-title" className={styles.sectionTitle}>
            Three ways to play
          </h2>
          <ul className={styles.modeList}>
            <li className={styles.mode}>
              <IconCue size={28} className={styles.modeIcon} />
              <div>
                <p className={styles.modeName}>Practice</p>
                <p className={styles.modeText}>The table to yourself. Work on the break or a tricky bank shot.</p>
              </div>
            </li>
            <li className={styles.mode}>
              <IconBot size={28} className={styles.modeIcon} />
              <div>
                <p className={styles.modeName}>The house bot</p>
                <p className={styles.modeText}>Easy, medium or hard. Good for a quick rack before your friends show up.</p>
              </div>
            </li>
            <li className={styles.mode}>
              <IconRack size={28} className={styles.modeIcon} />
              <div>
                <p className={styles.modeName}>A friend, online</p>
                <p className={styles.modeText}>Full 8-ball rules. You see their avatar walk the table and line up.</p>
              </div>
            </li>
          </ul>
          <LinkButton href="/login" size="lg" className={styles.modesCta}>
            Sign in to play
          </LinkButton>
        </section>
      </main>
      <footer className={site.footer}>
        <Logo variant="mark" height={22} tone="mono" />
        <span>Chalkhouse. Pool with friends, in the browser.</span>
      </footer>
    </>
  );
}
