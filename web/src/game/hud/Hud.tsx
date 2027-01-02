"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type CSSProperties } from "react";
import { useSettings, type KeyAction } from "@/lib/settings";
import { useKeyLabel } from "@/lib/keys";
import { SettingsPanel } from "@/app/_components/settings/SettingsPanel";
import {
  Button,
  Dialog,
  IconButton,
  IconHome,
  IconPlay,
  IconRefresh,
  IconTrophy,
  IconSettings,
  IconUsers,
  Kbd,
  Slider,
} from "@/ui";
import { director } from "../core/director";
import { AIM_VERB } from "../core/items";
import { isCursed } from "../core/pool";
import { rt } from "../core/runtime";
import { useHall } from "../core/hallStore";
import { myTurn, useGame } from "../core/store";
import { useTouch } from "../core/touch";
import { walkToTable } from "../core/walkOver";
import { useFps } from "../systems/fps";
import styles from "./hud.module.css";
import { RulesCard, ShotTip } from "./GameTips";
import { InteractHud } from "./InteractHud";
import { PlayerPlates } from "./PlayerPlates";
import { CurseFx, CurseNotes } from "./CurseFx";
import { EmoteWheel, TipsyFx } from "./EmoteWheel";
import { ItemBar } from "./ItemBar";
import { RewardSummary } from "./RewardSummary";
import { Scoreboard } from "./Scoreboard";
import { SpinPicker } from "./SpinPicker";
import { FineAim, TouchLeft, TouchMic, TouchRight } from "./TouchControls";
import { AskCard, ChatLog, ClockPill, OnlinePrompt, RoomButtons, RoomPanels } from "./RoomHud";
import { Talkers, VoiceHud } from "./VoiceHud";

const BANNER_MS = 3600;
/** The turn capsule already says whose shot it is. */
const TURN_ONLY = /^(your|[^.!?]+'s) (shot|turn)\.?$/i;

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
  const mode = useGame((s) => s.mode);
  const mine = useGame(myTurn);
  const locked = useGame((s) => s.pointerLocked);
  const stepKey = useBoundKey("stepUp");
  const selected = useGame((s) => s.selectedItem);
  const touch = useTouch((s) => s.on);
  const hasShot = useTouch((s) => s.shot);

  if (touch && (selected || control === "placing")) {
    return (
      <div className={`${styles.prompt} ${styles.interactive}`}>
        <span>{selected ? `Tap the table to ${AIM_VERB[selected]}` : "Tap the cloth to place the cue ball"}</span>
        <Button variant="secondary" onClick={() => (selected ? useGame.setState({ selectedItem: null }) : director.standUp())}>
          {selected ? "Put away" : "Cancel"}
        </Button>
      </div>
    );
  }
  if (touch && control === "aim") {
    return hasShot ? <span /> : <div className={`${styles.prompt} ${styles.promptMuted}`}>Drag to aim, pull the bar to shoot</div>;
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
  if (control !== "walk") return <span />;
  // Every shot starts with the same walk: on a phone one tap does it.
  if (touch && mine && !canStepUp && game && game.phase !== "over") {
    return (
      <button type="button" className={`${styles.prompt} ${styles.interactive}`} onClick={walkToTable}>
        Go to the table
      </button>
    );
  }
  // In a room the table in front of you may be somebody else's, or nobody's.
  if (mode === "online" && !(mine && canStepUp)) return <OnlinePrompt />;
  if (!game) return <span />;
  if (!mine) {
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
  const touch = useTouch((s) => s.on);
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
            {mode === "online" ? "Leave the room" : "Leave table"}
          </Button>
          {mode === "online" && (
            <Button
              variant="secondary"
              icon={<IconUsers />}
              onClick={() => {
                close();
                useHall.setState({ info: true });
              }}
            >
              Room and people
            </Button>
          )}
          {mode !== "online" && (
            <Button variant="secondary" icon={<IconRefresh />} onClick={() => (director.rematch(), close())}>
              Rerack
            </Button>
          )}
          <Button onClick={close}>Resume</Button>
        </>
      }
    >
      <SettingsPanel fill initial={touch ? 'controls' : 'sound'} />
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

function GameOver() {
  const control = useGame((s) => s.control);
  const game = useGame((s) => s.game);
  const mySeat = useGame((s) => s.mySeat);
  const mode = useGame((s) => s.mode);
  const seats = useGame((s) => s.seats);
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
          <Button icon={<IconRefresh />} onClick={() => director.rematch()}>
            Rack them up
          </Button>
        </>
      }
    >
      <Scoreboard order={order} />
      {mode !== "practice" && <RewardSummary />}
    </Dialog>
  );
}

export function Hud() {
  const control = useGame((s) => s.control);
  const locked = useGame((s) => s.pointerLocked);
  const touch = useTouch((s) => s.on);
  const scale = useSettings((s) => s.touchScale);
  const lefty = useSettings((s) => s.leftHanded);
  const aiming = control === "aim";
  return (
    <>
      <TipsyFx />
      <div
        className={styles.hud}
        data-touch={touch || undefined}
        data-lefty={(touch && lefty) || undefined}
        data-aiming={aiming || undefined}
        style={touch ? ({ "--tk": scale } as CSSProperties) : undefined}
      >
        <PlayerPlates />
        <Banner />
        <div className={styles.bottom}>
          {touch ? (
            <TouchLeft />
          ) : (
            <div className={styles.bottomLeft}>
              <ChatLog />
              <RulesCard />
              <Hints />
            </div>
          )}
          <div className={styles.bottomCenter}>
            <ClockPill />
            <AskCard />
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
            {touch && aiming && <FineAim />}
          </div>
          {touch ? <TouchRight /> : <ShotPanel />}
        </div>
      </div>
      {(locked || touch) && !aiming && control !== "loading" && <span className={styles.crosshair} aria-hidden />}
      {touch && <RulesCard />}
      {touch && <ChatLog />}
      <div className={`${styles.menuButton} ${styles.interactive}`} data-touch={touch || undefined}>
        <IconButton label="Menu" icon={<IconSettings />} variant="solid" onClick={() => useGame.setState({ paused: true })} />
        <RoomButtons />
        {touch && <TouchMic />}
        <Talkers />
      </div>
      <FpsCounter />
      <EmoteWheel />
      <CurseFx />
      <RoomPanels />
      <PauseMenu />
      <GameOver />
    </>
  );
}
