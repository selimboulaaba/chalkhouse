// What the HUD and the settings show about the microphone and voice chat. Small on purpose: the
// settings page loads it without the 3D game.

import { create } from "zustand";
import { keep } from "../core/keep";

export type MicState = "off" | "opening" | "live" | "denied" | "missing" | "busy" | "unsupported";
/** "waiting": on here, but the other player hasn't switched it on (or isn't there). */
export type VoiceStatus = "off" | "waiting" | "connecting" | "connected" | "failed";

type VoiceStore = {
  mic: MicState;
  /** In an online match on a server that supports voice chat. */
  available: boolean;
  status: VoiceStatus;
  /** Switched off by yourself, with an open mic. */
  muted: boolean;
  /** You are being heard right now. */
  speaking: boolean;
  peerMuted: boolean;
  peerSpeaking: boolean;
  /** You don't want to hear the other player in this match. */
  silenced: boolean;
  notice: { id: number; text: string } | null;
};

export const VOICE_IDLE: Omit<VoiceStore, "mic"> = {
  available: false,
  status: "off",
  muted: false,
  speaking: false,
  peerMuted: false,
  peerSpeaking: false,
  silenced: false,
  notice: null,
};

export const useVoice = keep("voice-store", () => create<VoiceStore>(() => ({ mic: "off", ...VOICE_IDLE })));

let noticeId = 0;
export function voiceNotice(text: string): void {
  useVoice.setState({ notice: { id: ++noticeId, text } });
}

/** What to tell a player whose microphone doesn't work. */
export const MIC_PROBLEM: Partial<Record<MicState, string>> = {
  denied: "Your browser blocks the microphone. Allow it from the icon next to the address, then try again.",
  missing: "No microphone found. Plug one in and it will be picked up.",
  busy: "The microphone can't be opened. Another app may be using it.",
  unsupported: "This browser can't use a microphone here.",
};
