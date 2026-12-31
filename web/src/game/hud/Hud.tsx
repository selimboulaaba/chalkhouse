"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { useSettings, type Quality } from "@/lib/settings";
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
  IconSettings,
  Kbd,
  Panel,
  PanelHeader,
  Select,
  Slider,
  Toggle,
  toast,
} from "@/ui";
import { director } from "../core/director";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { setVolume } from "../systems/audio";
import styles from "./hud.module.css";
import { PlayerPlates } from "./PlayerPlates";
import { SpinPicker } from "./SpinPicker";

const BANNER_MS = 3600;

function Banner() {
  const banner = useGame((s) => s.banner);
  return (
    <div className={styles.bannerSlot} role="status" aria-live="polite">
      {banner && <BannerPill key={banner.id} text={banner.text} tone={banner.tone} />}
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

  if (control === "placing") {
    return (
      <div className={styles.prompt}>
        <span>Click the cloth to place the cue ball</span>
        <Kbd>Esc</Kbd>
        <span className={styles.muted}>cancel</span>
      </div>
    );
  }
  if (control === "aim") {
    return (
      <div className={`${styles.prompt} ${styles.promptMuted}`}>
        {locked ? "Hold the mouse button, draw back, release to shoot" : "Click the table to aim with the mouse"}
      </div>
    );
  }
  if (control !== "walk" || !game) return <span />;
  const myTurn = mode === "practice" || game.turn === mySeat;
  if (!myTurn) {
    return <div className={`${styles.prompt} ${styles.promptMuted}`}>Watch their shot, or walk around the table</div>;
  }
  if (canStepUp) {
    return (
      <button type="button" className={`${styles.prompt} ${styles.interactive}`} onClick={() => director.stepUp()} style={{ cursor: "pointer", color: "inherit", border: 0, font: "inherit" }}>
        <Kbd>E</Kbd>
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
  const [manual, setManual] = useState(0.5);
  if (control !== "aim") return <span />;
  return (
    <div className={`${styles.shotPanel} ${styles.interactive}`}>
      <SpinPicker x={spinX} y={spinY} onChange={(x, y) => director.setSpin(x, y)} />
      <div className={styles.shotCol}>
        <Slider
          orientation="vertical"
          variant="power"
          length="132px"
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

function Hints() {
  const control = useGame((s) => s.control);
  const rows: [string[], string][] =
    control === "aim"
      ? [
          [["Mouse"], "Aim, up/down to raise the view"],
          [["Shift"], "Fine aim"],
          [["Hold", "drag"], "Draw the cue back, release"],
          [["Arrows"], "Spin"],
          [["Esc"], "Stand up"],
        ]
      : [
          [["W", "A", "S", "D"], "Walk"],
          [["Shift"], "Jog"],
          [["Mouse"], "Look around"],
          [["E"], "Step up to the shot"],
          [["Tab"], "View from above"],
          [["Esc"], "Menu"],
        ];
  if (control === "loading" || control === "placing") return <span />;
  return (
    <div className={styles.hints} aria-label="Controls">
      {rows.map(([keys, label]) => (
        <div key={label} className={styles.hint}>
          <span>
            {keys.map((k) => (
              <Kbd key={k}>{k}</Kbd>
            ))}
          </span>
          <span>{label}</span>
        </div>
      ))}
    </div>
  );
}

function PauseMenu() {
  const paused = useGame((s) => s.paused);
  const mode = useGame((s) => s.mode);
  const router = useRouter();
  const settings = useSettings();
  const close = () => useGame.setState({ paused: false });
  return (
    <Dialog
      open={paused}
      onClose={close}
      title="Paused"
      size="sm"
      footer={
        <>
          <Button variant="ghost" icon={<IconHome />} onClick={() => router.push("/home")}>
            Leave table
          </Button>
          <Button onClick={close}>Resume</Button>
        </>
      }
    >
      <div className={styles.menuList}>
        <Slider
          label="Volume"
          min={0}
          max={1}
          step={0.05}
          value={settings.volume}
          onChange={(v) => {
            settings.setVolume(v);
            setVolume(v);
          }}
          showValue
          formatValue={(v) => `${Math.round(v * 100)}%`}
        />
        <Slider
          label="Camera sensitivity"
          min={0.2}
          max={3}
          step={0.1}
          value={settings.cameraSensitivity}
          onChange={settings.setCameraSensitivity}
          showValue
          formatValue={(v) => `${v.toFixed(1)}×`}
        />
        <Toggle label="Invert vertical look" checked={settings.invertY} onChange={settings.setInvertY} />
        <Select<Quality>
          label="Graphics quality"
          value={settings.quality}
          onChange={settings.setQuality}
          options={[
            { value: "high", label: "High", description: "Sharp shadows, full resolution" },
            { value: "medium", label: "Medium", description: "Lighter shadows" },
            { value: "low", label: "Low", description: "For older laptops" },
          ]}
        />
        {mode !== "online" && (
          <Button variant="secondary" icon={<IconRefresh />} onClick={() => (director.rematch(), close())}>
            Rerack
          </Button>
        )}
      </div>
    </Dialog>
  );
}

function GameOver() {
  const control = useGame((s) => s.control);
  const game = useGame((s) => s.game);
  const mySeat = useGame((s) => s.mySeat);
  const mode = useGame((s) => s.mode);
  const seats = useGame((s) => s.seats);
  const requested = useGame((s) => s.rematchRequested);
  const router = useRouter();
  // Dismissal is remembered per finished rack, so the next game-over opens again.
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  if (!game || game.winner === null) return null;
  const dismissed = dismissedAt === game.shot_number;
  const won = mode === "practice" || game.winner === mySeat;
  const winnerName = seats[game.winner]?.name ?? "Your opponent";
  return (
    <Dialog
      open={control === "over" && !dismissed}
      onClose={() => setDismissedAt(game.shot_number)}
      title={mode === "practice" ? "Rack cleared" : won ? "You won the rack" : `${winnerName} won the rack`}
      description={useGame.getState().banner?.text}
      size="sm"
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
    />
  );
}

function Lobby() {
  const control = useGame((s) => s.control);
  const code = useGame((s) => s.matchCode);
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
      <Panel className={styles.lobby} rail padding="lg">
        <PanelHeader title="Waiting for your friend" subtitle="Share the code or the link. You can walk around while you wait." />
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
              <Avatar avatar={f.user.avatar} name={f.user.username} size={32} online />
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
  return (
    <>
      <div className={styles.hud}>
        <PlayerPlates />
        <Banner />
        <div className={styles.bottom}>
          <Hints />
          <Prompt />
          <ShotPanel />
        </div>
      </div>
      {locked && control === "walk" && <span className={styles.crosshair} aria-hidden />}
      <div className={`${styles.topLeftButtons} ${styles.interactive}`} style={{ left: "auto", right: 16, transform: "translateY(78px)" }}>
        <IconButton label="Menu" icon={<IconSettings />} variant="solid" onClick={() => useGame.setState({ paused: true })} />
      </div>
      <Lobby />
      <PauseMenu />
      <GameOver />
    </>
  );
}
