"use client";

import { useEffect, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import { useKeyLabel } from "@/lib/keys";
import { useSettings } from "@/lib/settings";
import { Button, IconMic, IconMicOff, Kbd } from "@/ui";
import { nameById, players, useHall } from "../core/hallStore";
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
  const waiting = useGame((s) => s.control === "loading");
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

const MAX_TALKERS = 3;

/** Your microphone and whoever speaks, unless the plates at the top show them already. */
export function Talkers() {
  const touch = useTouch((s) => s.on);
  const myId = useHall((s) => s.myId);
  const on = useVoice((s) => s.on);
  const plates = useGame((s) => s.game !== null);
  const shown = useHall(useShallow((s) => (plates ? players(s.tables[s.focus]) : [])));
  const silenced = useHall((s) => s.silenced);
  const speaking = useVoice(useShallow((s) => Object.keys(s.peers).filter((id) => s.peers[id].speaking)));
  const talkers = speaking.filter((id) => !shown.includes(id) && !silenced.includes(id)).slice(0, MAX_TALKERS);
  // On a phone the microphone button shows yours.
  const mine = on && !touch && myId !== null && !shown.includes(myId);
  if (!mine && talkers.length === 0) return null;
  return (
    <div className={styles.talkers} data-touch={touch || undefined}>
      {mine && (
        <span className={styles.talker}>
          You
          <VoiceBadge userId={myId} />
        </span>
      )}
      {talkers.map((id) => (
        <span key={id} className={styles.talker}>
          <span className={styles.talkerName}>{nameById(id)}</span>
          <VoiceBadge userId={id} />
        </span>
      ))}
    </div>
  );
}

/** Next to a player's name: whether they can be heard, and lit while they speak. */
export function VoiceBadge({ userId }: { userId: string | undefined }) {
  const mine = useHall((s) => s.myId === userId);
  const ptt = useSettings((s) => s.voiceMode === "ptt");
  const on = useVoice((s) => (mine ? s.on : !!userId && s.peers[userId]?.status === "connected"));
  const silenced = useHall((s) => !!userId && s.silenced.includes(userId));
  const muted = useVoice((s) => (mine ? s.muted || (s.mic !== "live" && s.mic !== "opening") : silenced || (!!userId && s.peers[userId]?.muted)));
  const speaking = useVoice((s) => (mine ? s.speaking : !!userId && s.peers[userId]?.speaking));
  if (!on) return null;
  const text = muted ? "Microphone off" : speaking ? "Speaking" : mine && ptt ? "Push to talk" : "Microphone on";
  const MicIcon = muted ? IconMicOff : IconMic;
  return (
    <span className={styles.badge} data-speaking={(speaking && !muted) || undefined} data-muted={muted || undefined}>
      <MicIcon size={16} title={text} />
    </span>
  );
}
