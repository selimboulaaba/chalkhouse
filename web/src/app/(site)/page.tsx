import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { Avatar, BallFace, Button, ItemIcon, Kbd, LinkButton, Logo } from "@/ui";
import { HeroTable } from "../_components/HeroTable";
import { PlayBotLink, SabotageSwitch } from "../_components/SabotageSwitch";
import { LandingRedirect } from "../_components/LandingRedirect";
import styles from "../_components/landing.module.css";
import aimShot from "../_components/shots/aim.webp";
import roomShot from "../_components/shots/room.webp";
import breakShot from "../_components/shots/break.webp";

export const metadata: Metadata = {
  title: { absolute: "Chalkhouse: 8-ball with your friends" },
};

const FRIENDS = [
  { name: "Maya", color: "#1C8F5A", hat: "beanie" as const },
  { name: "Theo", color: "#E5432B", hat: "fedora" as const },
  { name: "Jules", color: "#FFC62E", hat: "none" as const },
  { name: "Ade", color: "#7A4BC2", hat: "cowboy" as const },
];

const JUNK = [
  { id: "tv", name: "Old TV" },
  { id: "chicken", name: "Rubber chicken" },
  { id: "beer", name: "Spilled beer" },
  { id: "airhorn", name: "Air horn" },
  { id: "butter", name: "Butter" },
  { id: "smoke", name: "Smoke bomb" },
  { id: "gum", name: "Chewing gum" },
  { id: "bouncer", name: "Bouncer" },
] as const;

const CONTROLS: Array<{ keys: string[]; text: string }> = [
  { keys: ["W", "A", "S", "D"], text: "Walk around the table. Hold Shift to jog." },
  { keys: ["E"], text: "Step up to the cue ball when it's your turn." },
  { keys: ["Hold", "Pull", "Release"], text: "Pull back to set power, let go to shoot." },
  { keys: ["1 to 5"], text: "Pick a sabotage item on their turn. Click to throw it." },
  { keys: ["F"], text: "Pick up the TV. Yes, to throw it." },
];

const WAYS = [
  { n: 1, href: "/play/solo?mode=practice", name: "Practice", text: "The table to yourself. Work on the break or a tricky bank shot." },
  { n: 8, href: "/play/solo?mode=bot&level=medium", name: "The house bot", text: "Easy, medium or hard. Good for a quick rack before your friends show up." },
  { n: 11, href: "/login", name: "A friend, online", text: "Full 8-ball rules. You see their avatar walk the table and line up." },
];

export default function LandingPage() {
  return (
    <>
      <LandingRedirect />
      <main className={styles.landing}>
        <HeroTable>
          <div className={styles.heroText}>
            <h1 id="hero-title" className={styles.heroTitle} data-cushion>
              Pool night, wherever your friends are.
            </h1>
            <p className={styles.heroLede} data-cushion>
              Walk up to a real table, line up your shot and play 8‑ball against a friend or the house bot. It all runs in your
              browser.
            </p>
            <div className={styles.heroActions} data-cushion>
              <LinkButton href="/login" size="lg">
                Sign in to play
              </LinkButton>
              <PlayBotLink variant="secondary">Play the bot now</PlayBotLink>
            </div>
          </div>
        </HeroTable>

        <section className={styles.room} aria-labelledby="room-title">
          <div className={styles.roomHead}>
            <h2 id="room-title" className={styles.bigTitle}>
              It&rsquo;s a room, not a menu
            </h2>
            <p className={styles.sectionText}>
              You play as yourself, walking around the hall. When it&rsquo;s your turn, step up, pick your spin and pull back
              the cue.
            </p>
          </div>
          <Image src={roomShot} alt="The hall in the game, seen through your own eyes as you walk up to the table" sizes="(max-width: 1400px) 100vw, 1360px" className={styles.shotWide} />
          <div className={styles.shotPair}>
            <figure>
              <Image src={aimShot} alt="Lining up a shot from behind the cue, with the spin and power controls" sizes="(max-width: 760px) 100vw, 680px" />
              <figcaption>Get down on the shot. The line shows where both balls go.</figcaption>
            </figure>
            <figure>
              <Image src={breakShot} alt="The balls spreading across the table after the break" sizes="(max-width: 760px) 100vw, 680px" />
              <figcaption>Then stand back and watch the balls run.</figcaption>
            </figure>
          </div>
        </section>

        <section className={`on-card ${styles.friends}`} aria-labelledby="friends-title">
          <div className={styles.friendsText}>
            <h2 id="friends-title" className={styles.sectionTitle}>
              Your regulars, one click away
            </h2>
            <p className={styles.sectionText}>
              Add friends by username and see who&rsquo;s in the hall. Send an invite and they get a notification with an Accept
              button that drops them straight at your table. Or share a link to your table with anyone.
            </p>
          </div>
          <div className={styles.crowd} aria-hidden="true">
            {FRIENDS.map((f) => (
              <Avatar key={f.name} avatar={{ color: f.color, hat: f.hat, cue: "walnut" }} name={f.name} size={200} decorative className={styles.head} />
            ))}
            <div className={`on-feature ${styles.invite}`}>
              <Avatar avatar={{ color: "#FF5A43", hat: "crown", cue: "ebony" }} name="Sam" size={64} decorative />
              <div>
                <p className={styles.inviteTitle}>Sam invited you to a game</p>
                <div className={styles.inviteActions}>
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

        <section className={`on-red ${styles.sabotage}`} aria-labelledby="sabotage-title">
          <div className={styles.sabotageHead}>
            <h2 id="sabotage-title" className={styles.bigTitle}>
              Their turn is your turn to be annoying
            </h2>
            <div>
              <p className={styles.sectionText}>
                Throw the TV on the table. Spit on the cloth. Finish racks for chips and buy worse ideas in the shop. There are
                limits, and your opponent has pockets too.
              </p>
              <div className={styles.sabotageActions}>
                <PlayBotLink>Play the bot</PlayBotLink>
                <LinkButton href="/shop" size="lg" variant="secondary">
                  See the shop
                </LinkButton>
              </div>
            </div>
          </div>
          <ul className={styles.junk}>
            {JUNK.map((i) => (
              <li key={i.id}>
                <ItemIcon id={i.id} size={132} />
                <span>{i.name}</span>
              </li>
            ))}
          </ul>
          <SabotageSwitch className={styles.sabotageSwitch} />
        </section>

        <section className={styles.controls} aria-labelledby="controls-title">
          <h2 id="controls-title" className={styles.sectionTitle}>
            Five things to know
          </h2>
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

        <section className={`on-feature ${styles.ways}`} aria-labelledby="ways-title">
          <h2 id="ways-title" className={styles.sectionTitle}>
            Pick a table
          </h2>
          <ul>
            {WAYS.map((w) => (
              <li key={w.name}>
                <Link href={w.href} className={styles.way}>
                  <svg viewBox="-57 -57 114 114" className={styles.wayBall} aria-hidden="true">
                    <BallFace n={w.n} />
                  </svg>
                  <span className={styles.wayName}>{w.name}</span>
                  <span className={styles.wayText}>{w.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <footer className={styles.footer}>
        <p>Pool with friends, in the browser. New here? Signing in with your email creates your account. The bot doesn&apos;t need one.</p>
        <Logo className={styles.footerLogo} />
      </footer>
    </>
  );
}
