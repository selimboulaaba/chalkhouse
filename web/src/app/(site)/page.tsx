import type { Metadata } from "next";
import Image from "next/image";
import { Avatar, Button, ItemIcon, Kbd, LinkButton, Logo } from "@/ui";
import { Ways } from "../_components/GamePicker";
import { HeroTable } from "../_components/HeroTable";
import { PlayBotLink, SabotageSwitch } from "../_components/SabotageSwitch";
import { InstallCard } from "../_components/InstallCard";
import { LandingRedirect } from "../_components/LandingRedirect";
import styles from "../_components/landing.module.css";
import aimShot from "../_components/shots/aim.webp";
import roomShot from "../_components/shots/room.webp";
import breakShot from "../_components/shots/break.webp";

export const metadata: Metadata = {
  title: { absolute: "Chalkhouse: pool and snooker with your friends" },
};

const FRIENDS = [
  { name: "Maya", color: "#1C8F5A", hat: "beanie" as const },
  { name: "Theo", color: "#E5432B", hat: "fedora" as const },
  { name: "Jules", color: "#FFC62E", hat: "none" as const },
  { name: "Ade", color: "#7A4BC2", hat: "cowboy" as const },
];

const FACTS = [
  { title: "Three tables", text: "One for snooker, two for 8‑ball and 9‑ball. Different games can run side by side." },
  { title: "Up to 16 people", text: "Play alone, 1 vs 1 or 2 vs 2. Everybody else can watch, chat and wait in line." },
  { title: "A bot when you need one", text: "Short of a player? The house bot takes a free place, and gives it back when somebody wants it." },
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
  { keys: ["W", "A", "S", "D"], text: "Walk around the table. Hold Shift to jog, C to crouch." },
  { keys: ["E"], text: "Step up to the cue ball when it's your turn." },
  { keys: ["Hold", "Pull", "Release"], text: "Pull back to set power, let go to shoot." },
  { keys: ["1 to 5"], text: "Pick a sabotage item at any time. Click to throw it." },
  { keys: ["F"], text: "Pick up the TV. Yes, to throw it." },
];

/** The same five for fingers. The stylesheet shows one of the two lists, so the page stays static. */
const TOUCH_CONTROLS: typeof CONTROLS = [
  { keys: ["Go to the table"], text: "One tap walks you to your shot. Use the stick to walk around yourself." },
  { keys: ["Drag"], text: "Aim with a finger anywhere on the view. The Fine aim wheel does the last bit." },
  { keys: ["Pull", "Let go"], text: "Pull the power bar down, let go to shoot." },
  { keys: ["Tap", "Tap"], text: "Tap a sabotage item at any time, then tap where to throw it." },
  { keys: ["Pick up"], text: "Walk up to the TV and pick it up. Yes, to throw it." },
];

function ControlList({ controls, className }: { controls: typeof CONTROLS; className: string }) {
  return (
    <dl className={`${styles.controlList} ${className}`}>
      {controls.map((c) => (
        <div key={c.text} className={styles.controlRow}>
          <dt className={styles.controlKeys}>
            {c.keys.map((k, i) => (
              <Kbd key={i}>{k}</Kbd>
            ))}
          </dt>
          <dd className={styles.controlText}>{c.text}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function LandingPage() {
  return (
    <>
      <LandingRedirect />
      <main className={styles.landing}>
        <HeroTable labelledBy="hero-title">
          <div className={styles.heroText}>
            <h1 id="hero-title" className={styles.heroTitle} data-cushion>
              Pool night, wherever your friends are.
            </h1>
            <p className={styles.heroLede} data-cushion>
              8‑ball, 9‑ball and snooker in a 3D pool hall you walk around in. Play the house bot right now, or open a room and bring your friends.
            </p>
            <div className={styles.heroActions} data-cushion>
              <PlayBotLink>Play the bot now</PlayBotLink>
              <LinkButton href="/login" size="lg" variant="secondary">
                Sign in to play friends
              </LinkButton>
            </div>
            <p className={styles.heroNote} data-cushion>
              Runs in your browser. The bot needs no account.
            </p>
          </div>
        </HeroTable>

        <section className={`on-card ${styles.ways}`} aria-labelledby="ways-title">
          <h2 id="ways-title" className={styles.sectionTitle}>
            What do you want to play?
          </h2>
          <Ways />
        </section>

        <section className={styles.room} aria-labelledby="room-title">
          <div className={styles.roomHead}>
            <h2 id="room-title" className={styles.bigTitle}>
              It&rsquo;s a room, not a menu
            </h2>
            <p className={styles.sectionText}>
              Walk in, look around and pick a table. When it&rsquo;s your turn, step up, choose your spin and pull back the cue.
            </p>
          </div>
          <Image src={roomShot} alt="The hall in the game, seen through your own eyes as you walk up to the table" sizes="(max-width: 1400px) 100vw, 1360px" className={styles.shotWide} />
          <ul className={styles.facts}>
            {FACTS.map((f) => (
              <li key={f.title}>
                <h3 className={styles.factTitle}>{f.title}</h3>
                <p>{f.text}</p>
              </li>
            ))}
          </ul>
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
              Add friends by username and see who&rsquo;s online. Accept an invite and you walk straight into the room. Anyone else can come in with
              your link or code, or you make the room public and see who turns up.
            </p>
          </div>
          <div className={styles.crowd} aria-hidden="true">
            {FRIENDS.map((f) => (
              <Avatar key={f.name} avatar={{ color: f.color, hat: f.hat, cue: "walnut" }} name={f.name} size={200} decorative className={styles.head} />
            ))}
            <div className={`on-feature ${styles.invite}`}>
              <Avatar avatar={{ color: "#FF5A43", hat: "crown", cue: "ebony" }} name="Sam" size={64} decorative />
              <div>
                <p className={styles.inviteTitle}>Sam invited you to Sam’s room</p>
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
              Any turn is your turn to be annoying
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
          <ControlList controls={CONTROLS} className={styles.forKeys} />
          <ControlList controls={TOUCH_CONTROLS} className={styles.forFingers} />
        </section>

        <InstallCard />
      </main>
      <footer className={styles.footer}>
        <p>Pool with friends, in the browser. New here? Signing in with your email creates your account. The bot doesn&apos;t need one.</p>
        <Logo className={styles.footerLogo} />
      </footer>
    </>
  );
}
