// The magic 8-ball: shake it and it answers. Everyone in the room gets to read it.

import { roomToast } from "../scene/room/store";
import { GESTURES, startGesture } from "./gestures";
import type { AvatarRuntime } from "./runtime";

const ANSWERS = [
  "It is certain",
  "Without a doubt",
  "Yes, if you chalk up",
  "Signs point to yes",
  "Ask again after the break",
  "Better not tell you now",
  "Reply hazy, clean the cue ball",
  "Don't count on it",
  "My sources say no",
  "Very doubtful",
  "You will scratch",
  "Play the safety",
] as const;

export const pickAnswer = (): number => Math.floor(Math.random() * ANSWERS.length);

/** `name`: who asks, if it isn't you. */
export function shakeBall(who: AvatarRuntime, answer: number, name?: string): void {
  const text = ANSWERS[answer];
  if (!text) return; // from a newer version
  startGesture(who, "shake");
  const g = who.gesture!;
  // Cut short, it keeps the answer to itself.
  g.onRelease = () => {
    if (g.t >= GESTURES.shake.release) roomToast(name ? `The 8-ball tells ${name}: ${text}` : `The 8-ball says: ${text}`);
  };
}
