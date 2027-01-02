"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useSettings, type KeyAction } from "@/lib/settings";
import { useKeyLabel } from "@/lib/keys";
import { SettingsPanel } from "@/app/_components/settings/SettingsPanel";
import { gameName, type Rules } from "@/lib/games";
import type { Friend } from "@/lib/types";
import {
  Avatar,
  Button,
  Dialog,
  IconButton,
  IconCopy,
  IconHome,
  IconPlay,
  IconRefresh,
  IconSend,
  IconTrophy,
  IconSettings,
  Kbd,
  Panel,
  PanelHeader,
  Slider,
  toast,
} from "@/ui";
import { director } from "../core/director";
import { AIM_VERB } from "../core/items";
import { isCursed, type Group } from "../core/pool";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { useTouch } from "../core/touch";
import { useFps } from "../systems/fps";
import styles from "./hud.module.css";
import { RulesCard, ShotTip } from "./GameTips";
import { InteractHud } from "./InteractHud";
import { PlayerPlates } from "./PlayerPlates";
import { CurseFx, CurseNotes } from "./CurseFx";
import { EmoteWheel, TipsyFx } from "./EmoteWheel";
import { ItemBar } from "./ItemBar";
import { RewardSummary } from "./RewardSummary";
import { SpinPicker } from "./SpinPicker";
import { TouchLeft, TouchMic, TouchRight } from "./TouchControls";
import { MuteOpponent, VoiceHud } from "./VoiceHud";

const BANNER_MS = 3600;
/** The turn capsule already says whose shot it is. */
const TURN_ONLY = /^(your|opponent's) (shot|turn)\.?$/i;

function Banner() {
  const banner = useGame((s) => s.banner);
  return (
    <div className={styles.bannerSlot} role="status" aria-live="polite">
      {banner && !TURN_ONLY.test(banner.text) && <BannerPill key={banner.id} text={banner.text} tone={banner.tone} />}
    </div>
  );
}

/** Remounted per message (keyed), so each one gets a fresh fade timer. */
function BannerPill({ text, tone }: { text: string; tone: string }) {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (tone === "win" || tone === "lose") return;
    const t = setTimeout(() => setHidden(true), BANNER_MS);
    return () => clearTimeout(t);
  }, [tone]);
  return (
    <div className={`${styles.banner} ${hidden ? styles.bannerHide : ""}`} data-tone={tone}>
      {text}
    </div>
  );
}

function Prompt() {
  const control = useGame((s) => s.control);
  const canStepUp = useGame((s) => s.canStepUp);
  const game = useGame((s) => s.game);
  const mySeat = useGame((s) => s.mySeat);
  const mode = useGame((s) => s.mode);
  const locked = useGame((s) => s.pointerLocked);
  const stepKey = useBoundKey("stepUp");
  const selected = useGame((s) => s.selectedItem);
  const touch = useTouch((s) => s.on);
  const hasShot = useTouch((s) => s.shot);

  if (touch && (selected || control === "placing")) {
    return (
      <div className={`${styles.prompt} ${styles.interactive}`}>
        <span>{selected ? `Tap the table to ${AIM_VERB[selected]}` : "Tap the cloth to place the cue ball"}</span>
        <Button size="sm" variant="secondary" onClick={() => (selected ? useGame.setState({ selectedItem: null }) : director.standUp())}>
          {selected ? "Put away" : "Cancel"}
        </Button>
      </div>
    );
  }
  if (touch && control === "aim") {
    return hasShot ? <span /> : <div className={`${styles.prompt} ${styles.promptMuted}`}>Drag to aim, slowly for fine aim. Pull the bar down and let go to shoot</div>;
  }
  if (selected) {
    return (
      <div className={styles.prompt}>
        <span>Click the table to {AIM_VERB[selected]}</span>
        <Kbd>Esc</Kbd>
        <span className={styles.muted}>put away</span>
      </div>
    );
  }

  if (control === "placing") {
    return (
      <div className={styles.prompt}>
        <span>Look at the cloth and click to place the cue ball</span>
        <Kbd>Esc</Kbd>
        <span className={styles.muted}>cancel</span>
      </div>
    );
  }
  if (control === "aim") {
    return (
      <div className={`${styles.prompt} ${styles.promptMuted}`}>
        <span>{locked ? "Hold the mouse button, draw back, release to shoot" : "Click the table to aim with the mouse"}</span>
        {game?.ball_in_hand && (
          <>
            <Kbd>{stepKey}</Kbd>
            <span>move the ball</span>
          </>
        )}
      </div>
    );
  }
  if (control !== "walk" || !game) return <span />;
  const myTurn = mode === "practice" || game.turn === mySeat;
  if (!myTurn) {
    return <div className={`${styles.prompt} ${styles.promptMuted}`}>{game.sabotage ? "Their shot. Do your worst" : "Watch their shot, or walk around the table"}</div>;
  }
  if (canStepUp) {
    return (
      <button type="button" className={`${styles.prompt} ${styles.interactive}`} onClick={() => director.stepUp()}>
        <Kbd>{stepKey}</Kbd>
        <span>{game.ball_in_hand ? "Take ball in hand" : game.phase === "break" ? "Break" : "Take the shot"}</span>
      </button>
    );
  }
  return <div className={`${styles.prompt} ${styles.promptMuted}`}>Walk up to the table to shoot</div>;
}

function ShotPanel() {
  const control = useGame((s) => s.control);
  const power = useGame((s) => s.power);
  const spinX = useGame((s) => s.spinX);
  const spinY = useGame((s) => s.spinY);
  const buttered = useGame((s) => isCursed(s.game, s.mySeat, "butter"));
  const [manual, setManual] = useState(0.5);
  if (control !== "aim") return <span />;
  return (
    <div className={`${styles.shotPanel} ${styles.interactive}`}>
      <SpinPicker x={buttered ? 0 : spinX} y={buttered ? 0 : spinY} disabled={buttered} onChange={(x, y) => director.setSpin(x, y)} />
      <div className={styles.shotCol}>
        <Slider
          orientation="vertical"
          variant="power"
          length="164px"
          min={0}
          max={1}
          step={0.01}
          value={power > 0.01 ? power : manual}
          onChange={(v) => {
            setManual(v);
            rt.cue.pull = v;
          }}
          label="Power"
          formatValue={(v) => `${Math.round(v * 100)}%`}
          showValue
        />
        <Button size="sm" icon={<IconPlay />} onClick={() => director.shoot(power > 0.01 ? power : manual)}>
          Shoot
        </Button>
      </div>
    </div>
  );
}

/** Label of the primary key bound to an action (re-renders when bindings change). */
function useBoundKey(action: KeyAction): string {
  const code = useSettings((s) => s.keys[action][0] ?? s.keys[action][1]);
  const label = useKeyLabel();
  return label(code);
}

function Hints() {
  const control = useGame((s) => s.control);
  const showHints = useSettings((s) => s.showHints);
  const keys = useSettings((s) => s.keys);
  const label = useKeyLabel();
  const k = (a: KeyAction) => label(keys[a][0] ?? keys[a][1]);
  // Only what the screen doesn't already say. Every key is listed under Settings, Keys.
  const rows: [string[], string][] =
    control === "aim"
      ? [
          [["Right button"], "Fine aim"],
          [[k("moveTip"), "Mouse"], "Spin"],
          [["Wheel"], "Lean in or back"],
          [["Esc"], "Stand up"],
        ]
      : [
          [[k("forward"), k("left"), k("back"), k("right")], "Walk"],
          [[k("jog")], "Jog"],
          [[k("crouch")], "Crouch"],
          [[k("interact")], "Pick up, use"],
          [[k("emote")], "Gestures"],
          [["Esc"], "Menu"],
        ];
  if (!showHints || control === "loading" || control === "placing") return <span />;
  return (
    <div className={styles.hints} aria-label="Controls">
      {rows.map(([ks, text]) => (
        <div key={text} className={styles.hint}>
          <span>
            {ks.map((key, i) => (
              <Kbd key={`${key}-${i}`}>{key}</Kbd>
            ))}
          </span>
          <span>{text}</span>
        </div>
      ))}
    </div>
  );
}

function PauseMenu() {
  const paused = useGame((s) => s.paused);
  const mode = useGame((s) => s.mode);
  const router = useRouter();
  const close = () => useGame.setState({ paused: false });
  return (
    <Dialog
      open={paused}
      onClose={close}
      title="Paused"
      description="Settings save automatically and apply right away."
      size="xl"
      icon={<IconSettings size={22} />}
      bodyClassName={styles.settingsBody}
      footer={
        <>
          <Button variant="ghost" icon={<IconHome />} onClick={() => router.push("/home")}>
            Leave table
          </Button>
          <MuteOpponent />
          {mode !== "online" && (
            <Button variant="secondary" icon={<IconRefresh />} onClick={() => (director.rematch(), close())}>
              Rerack
            </Button>
          )}
          <Button onClick={close}>Resume</Button>
        </>
      }
    >
      <SettingsPanel fill />
    </Dialog>
  );
}

function FpsCounter() {
  const show = useSettings((s) => s.showFps);
  const fps = useFps((s) => s.fps);
  if (!show) return null;
  return (
    <div className={styles.fps} aria-label={`${fps} frames per second`}>
      {fps} <span>fps</span>
    </div>
  );
}

/** Under the loser's name. 9-ball has no groups, so there it's just the other player. */
function groupName(group: Group | undefined, rules: Rules): string {
  if (rules === "nine_ball") return "Runner-up";
  return group ? (group === "solids" ? "Solids" : "Stripes") : "Open table";
}

function GameOver() {
  const control = useGame((s) => s.control);
  const game = useGame((s) => s.game);
  const mySeat = useGame((s) => s.mySeat);
  const mode = useGame((s) => s.mode);
  const seats = useGame((s) => s.seats);
  const stats = useGame((s) => s.stats);
  const requested = useGame((s) => s.rematchRequested);
  const router = useRouter();
  // Dismissal is remembered per finished rack, so the next game-over opens again.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  if (!game || game.winner === null) return null;
  const dismissed = dismissedAt === game.shot_number;
  const won = mode === "practice" || game.winner === mySeat;
  const winnerName = seats[game.winner]?.name ?? "Your opponent";
  const order = mode === "practice" ? [0] : [mySeat, 1 - mySeat];
  return (
    <Dialog
      open={control === "over" && !dismissed}
      onClose={() => setDismissedAt(game.shot_number)}
      title={mode === "practice" ? "Rack cleared" : won ? "You won the rack" : `${winnerName} won the rack`}
      description={useGame.getState().banner?.text}
      size="md"
      tone={won ? "brass" : "danger"}
      icon={<IconTrophy size={22} />}
      footer={
        <>
          <Button variant="ghost" icon={<IconHome />} onClick={() => router.push("/home")}>
            Back to the hall
          </Button>
          <Button icon={<IconRefresh />} loading={requested} onClick={() => director.rematch()}>
            {mode === "online" ? (requested ? "Waiting for your friend" : "Play again") : "Rack them up"}
          </Button>
        </>
      }
    >
      <div className={styles.scoreboard} data-single={order.length === 1 || undefined}>
        {order.map((seat) => {
          const info = seats[seat];
          const st = stats[seat];
          const group = game.groups?.[seat];
          return (
            <div key={seat} className={styles.scoreCol} data-winner={game.winner === seat || undefined}>
              <Avatar avatar={info?.avatar as never} name={info?.name ?? "?"} size={76} decorative />
              <div className={styles.scoreName}>{info?.name ?? "Player"}</div>
              <div className={styles.scoreGroup}>
                {[
                  game.winner === seat && "Winner",
                  game.snooker ? `${game.snooker.scores[seat]} points` : game.winner !== seat && groupName(group, game.rules),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </div>
              <dl className={styles.scoreStats}>
                <div>
                  <dt>Shots</dt>
                  <dd>{st.shots}</dd>
                </div>
                <div>
                  <dt>Potted</dt>
                  <dd>{st.potted}</dd>
                </div>
                <div>
                  <dt>Fouls</dt>
                  <dd>{st.fouls}</dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
      {mode !== "practice" && <RewardSummary />}
    </Dialog>
  );
}

function Lobby() {
  const control = useGame((s) => s.control);
  const code = useGame((s) => s.matchCode);
  const rules = useGame((s) => s.rules);
  const matchId = director.currentMatchId;
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [sent, setSent] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (control !== "lobby") return;
    api.friends
      .list()
      .then((r) => setFriends(r.friends))
      .catch(() => setFriends([]));
  }, [control]);

  if (control !== "lobby" || !code) return null;
  const link = `${window.location.origin}/join/${code}`;
  const online = (friends ?? []).filter((f) => f.online);
  return (
    <div className={styles.center}>
      <Panel className={styles.lobby} padding="lg">
        <PanelHeader title="Waiting for your friend" subtitle={`The table is set for ${gameName(rules)}. Share the code or the link. You can walk around while you wait.`} />
        <div className={styles.codeRow}>
          <span className={styles.code} aria-label={`Match code ${code.split("").join(" ")}`}>
            {code}
          </span>
          <IconButton
            label="Copy invite link"
            icon={<IconCopy />}
            variant="outline"
            onClick={() => {
              void navigator.clipboard.writeText(link).then(() => toast.success("Link copied", link));
            }}
          />
        </div>
        <div>
          <div className={styles.muted}>Friends online</div>
          {friends === null && <div className={styles.muted}>Loading friends…</div>}
          {friends !== null && online.length === 0 && <div className={styles.muted}>None of your friends are online. Send them the link.</div>}
          {online.map((f) => (
            <div key={f.user.id} className={styles.friendRow}>
              <Avatar avatar={f.user.avatar} name={f.user.username} size={40} online />
              <span className={styles.friendName}>{f.user.username}</span>
              <Button
                size="sm"
                variant="secondary"
                icon={<IconSend />}
                disabled={sent[f.user.id] || !matchId}
                onClick={async () => {
                  try {
                    await api.invites.send(f.user.id, matchId!);
                    setSent((s) => ({ ...s, [f.user.id]: true }));
                  } catch (e) {
                    toast.error("Invite not sent", errorMessage(e));
                  }
                }}
              >
                {sent[f.user.id] ? "Invited" : "Invite"}
              </Button>
            </div>
          ))}
        </div>
      </Panel>
    </div>
  );
}

export function Hud() {
  const control = useGame((s) => s.control);
  const locked = useGame((s) => s.pointerLocked);
  const touch = useTouch((s) => s.on);
  const aiming = control === "aim";
  return (
    <>
      <TipsyFx />
      <div className={styles.hud} data-touch={touch || undefined} data-aiming={aiming || undefined}>
        <PlayerPlates />
        <Banner />
        <div className={styles.bottom}>
          {touch ? (
            <TouchLeft />
          ) : (
            <div className={styles.bottomLeft}>
              <RulesCard />
              <Hints />
            </div>
          )}
          <div className={styles.bottomCenter}>
            <VoiceHud />
            <InteractHud />
            <CurseNotes />
            {/* Items make you stand up, and a thumb needs the room. */}
            {!(touch && (aiming || control === "placing")) && (
              <div className={styles.items}>
                <ItemBar />
              </div>
            )}
            <ShotTip />
            <Prompt />
          </div>
          {touch ? <TouchRight /> : <ShotPanel />}
        </div>
      </div>
      {(locked || touch) && !aiming && control !== "loading" && <span className={styles.crosshair} aria-hidden />}
      {touch && <RulesCard />}
      <div className={`${styles.menuButton} ${styles.interactive}`} data-touch={touch || undefined}>
        <IconButton label="Menu" icon={<IconSettings />} variant="solid" onClick={() => useGame.setState({ paused: true })} />
        {touch && <TouchMic />}
      </div>
      <FpsCounter />
      <EmoteWheel />
      <CurseFx />
      <Lobby />
      <PauseMenu />
      <GameOver />
    </>
  );
}
