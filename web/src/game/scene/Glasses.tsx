"use client";

import { eyewear, eyewearMaterials } from "./characters/eyewear";

/** Goes on the same bone as the hat. "none" and unknown ids render nothing. */
export function Glasses({ id }: { id: string | undefined }) {
  const mats = eyewearMaterials();
  return (
    <>
      {/* dispose={null}: shared by every player wearing these. */}
      {eyewear(id ?? "none").map(({ key, geometry }) => (
        <mesh key={key} geometry={geometry} material={mats[key]} castShadow={key !== "clear"} dispose={null} />
      ))}
    </>
  );
}
