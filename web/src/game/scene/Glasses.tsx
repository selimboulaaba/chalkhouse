"use client";

import type { HeadFit } from "./characters/headFit";
import { eyewear, eyewearMaterials } from "./characters/eyewear";

/** Goes on the same bone as the hat. "none" and unknown ids render nothing. */
export function Glasses({ id, fit }: { id: string | undefined; fit: HeadFit }) {
  const mats = eyewearMaterials();
  return (
    <>
      {/* dispose={null}: shared by every player wearing these. */}
      {eyewear(id ?? "none", fit).map(({ key, geometry }) => (
        <mesh key={key} geometry={geometry} material={mats[key]} castShadow={key !== "clear"} dispose={null} />
      ))}
    </>
  );
}
