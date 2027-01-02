import { useMemo } from "react";
import { useHall } from "../core/hallStore";
import { rt, type AvatarRuntime } from "../core/runtime";
import { useGame } from "../core/store";

/** Everybody but you, for what is drawn once per person. Changes only when somebody comes or goes. */
export function usePeople(): AvatarRuntime[] {
  const mode = useGame((s) => s.mode);
  const ready = useGame((s) => s.control !== "loading");
  const who = useHall((s) => s.people.map((p) => `${p.slot} ${p.user.id}`).join());
  // eslint-disable-next-line react-hooks/exhaustive-deps -- rt.people is replaced just before these change
  return useMemo(() => [...rt.people], [mode, ready, who]);
}
