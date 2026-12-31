"use client";

import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import { create } from "zustand";

/** Frames per second, sampled twice a second (only while the counter is shown). */
export const useFps = create<{ fps: number }>(() => ({ fps: 0 }));

export function FpsProbe() {
  const acc = useRef({ frames: 0, time: 0 });
  useFrame((_, delta) => {
    const a = acc.current;
    a.frames += 1;
    a.time += delta;
    if (a.time >= 0.5) {
      useFps.setState({ fps: Math.round(a.frames / a.time) });
      a.frames = 0;
      a.time = 0;
    }
  });
  return null;
}
