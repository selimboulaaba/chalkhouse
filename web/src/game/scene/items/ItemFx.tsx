"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import { useSettings } from "@/lib/settings";
import { bus } from "../../core/events";
import { clearActiveEffects, ItemEffects, setActiveEffects } from "./fx";

/** Impact effects of every item: smash, splashes, horn, flash, block. See fx.ts. */
export function ItemFx() {
  const fancy = useSettings((s) => s.shadows !== "off");
  const fx = useMemo(() => new ItemEffects(fancy), [fancy]);
  useEffect(() => {
    setActiveEffects(fx);
    const offs = [bus.on("item:impact", (e) => fx.impact(e)), bus.on("cue:chalk", ({ x, y, z }) => fx.chalkDust(x, y, z))];
    return () => {
      offs.forEach((off) => off());
      clearActiveEffects(fx);
      fx.dispose();
    };
  }, [fx]);
  useFrame(({ camera }, dt) => fx.update(Math.min(dt, 0.05), camera));
  return <primitive object={fx.group} name="item-fx" />;
}
