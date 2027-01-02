// What the HUD and the settings show about the microphone and voice chat. Small on purpose: the
// settings page loads it without the 3D game.

import { create } from "zustand";
import { keep } from "../core/keep";

export type MicState = "off" | "opening" | "live" | "denied" | "missing" | "busy" | "unsupported";
/** "waiting": they lost the connection to the room. */
export type PeerStatus = "waiting" | "connecting" | "connected" | "failed";
export type Peer = { status: PeerStatus; muted: boolean; speaking: boolean };

type VoiceStore = {
  mic: MicState;
  /** You are in a private room with other people. */
  available: boolean;
  /** Switched on here. */
  on: boolean;
  /** Switched off by yourself, with an open mic. */
  muted: boolean;
  /** You are being heard right now. */
  speaking: boolean;
  /** People in the room who have it on too, by user id. */
  peers: Readonly<Record<string, Peer>>;
  notice: { id: number; text: string } | null;
};

export const VOICE_IDLE: Omit<VoiceStore, "mic"> = {
  available: false,
  on: false,
  muted: false,
  speaking: false,
  peers: {},
  notice: null,
};

export const useVoice = keep("voice-store", () => create<VoiceStore>(() => ({ mic: "off", ...VOICE_IDLE })));

/** Null: no longer connected to them. */
export function setPeer(userId: string, patch: Partial<Peer> | null): void {
  useVoice.setState(({ peers }) => {
    const { [userId]: old = { status: "connecting", muted: false, speaking: false } satisfies Peer, ...rest } = peers;
    return { peers: patch ? { ...rest, [userId]: { ...old, ...patch } } : rest };
  });
}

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
