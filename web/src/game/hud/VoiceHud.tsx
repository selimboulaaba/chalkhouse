"use client";

import { useEffect, useState } from "react";
import { useKeyLabel } from "@/lib/keys";
import { useSettings } from "@/lib/settings";
import { Button, IconMic, IconMicOff, IconVolume, Kbd } from "@/ui";
import { useGame } from "../core/store";
import { press, useTouch } from "../core/touch";
import { useVoice } from "../systems/voiceStore";
import styles from "./voice.module.css";

const OFFER_MS = 20_000;
const NOTICE_MS = 5_000;

/** Shows its content for a while. Key it, so each message gets a fresh timer. */
function Brief({ ms, children }: { ms: number; children: React.ReactNode }) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setGone(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return gone ? null : <div className={styles.pill}>{children}</div>;
}

/** The offer to switch voice chat on, and what went wrong with it. */
export function VoiceHud() {
  const available = useVoice((s) => s.available);
  const notice = useVoice((s) => s.notice);
  const setting = useSettings((s) => s.voice);
  const keys = useSettings((s) => s.keys.talk);
  const label = useKeyLabel();
  const touch = useTouch((s) => s.on);
  const waiting = useGame((s) => s.control === "lobby" || s.control === "loading");
  return (
    <div role="status" aria-live="polite">
      {notice ? (
        <Brief key={notice.id} ms={NOTICE_MS}>
          {notice.text}
        </Brief>
      ) : (
        available &&
        !waiting &&
        setting === "ask" && (
          <Brief ms={OFFER_MS}>
            {touch ? (
              <Button size="sm" icon={<IconMic />} onClick={() => press("talk", true)}>
                Turn on voice chat
              </Button>
            ) : (
              <>
                <Kbd>{label(keys[0] ?? keys[1])}</Kbd>
                <span>Turn on voice chat</span>
              </>
            )}
          </Brief>
        )
      )}
    </div>
  );
}

/** Next to a player's name: whether they can be heard, and lit while they speak. */
export function VoiceBadge({ mine }: { mine: boolean }) {
  const ptt = useSettings((s) => s.voiceMode === "ptt");
  const on = useVoice((s) => (mine ? s.status !== "off" : s.status === "connected"));
  const muted = useVoice((s) => (mine ? s.muted || (s.mic !== "live" && s.mic !== "opening") : s.peerMuted || s.silenced));
  const speaking = useVoice((s) => (mine ? s.speaking : s.peerSpeaking));
  if (!on) return null;
  const text = muted ? "Microphone off" : speaking ? "Speaking" : mine && ptt ? "Push to talk" : "Microphone on";
  const MicIcon = muted ? IconMicOff : IconMic;
  return (
    <span className={styles.badge} data-speaking={(speaking && !muted) || undefined} data-muted={muted || undefined}>
      <MicIcon size={16} title={text} />
    </span>
  );
}

/** In the menu: stop hearing the other player for the rest of this match. */
export function MuteOpponent() {
  const on = useVoice((s) => s.status !== "off");
  const silenced = useVoice((s) => s.silenced);
  if (!on) return null;
  return (
    <Button variant="secondary" icon={<IconVolume />} aria-pressed={silenced} onClick={() => useVoice.setState({ silenced: !silenced })}>
      {silenced ? "Unmute opponent" : "Mute opponent"}
    </Button>
  );
}
