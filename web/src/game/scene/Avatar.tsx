"use client";
/* eslint-disable react-hooks/immutability -- the R3F render loop mutates runtime objects (rt, scratch vectors) by design. */

import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import type { AvatarRuntime } from "../core/runtime";
import type { AvatarLook } from "../core/store";

type Props = { body: AvatarRuntime; look: AvatarLook; name?: string; showTag?: boolean };

const SKIN = "#C99A7A";

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex);
  c.offsetHSL(0, -0.05, k);
  return `#${c.getHexString()}`;
}

/** Stylized pool player: jointed limbs under named pivots, procedural walk/aim poses. */
export function Avatar({ body, look, name, showTag = true }: Props) {
  const root = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const phase = useRef(0);
  const bend = useRef(0);

  const mats = useMemo(
    () => ({
      shirt: new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.75 }),
      vest: new THREE.MeshStandardMaterial({ color: shade(look.color, -0.18), roughness: 0.7 }),
      pants: new THREE.MeshStandardMaterial({ color: "#1B2230", roughness: 0.85 }),
      skin: new THREE.MeshStandardMaterial({ color: SKIN, roughness: 0.6 }),
      shoe: new THREE.MeshPhysicalMaterial({ color: "#14100D", roughness: 0.35, clearcoat: 0.6 }),
      hat: new THREE.MeshStandardMaterial({ color: look.hat === "crown" ? "#C9A04E" : shade(look.color, -0.3), roughness: look.hat === "crown" ? 0.3 : 0.8, metalness: look.hat === "crown" ? 1 : 0 }),
      band: new THREE.MeshStandardMaterial({ color: "#C9A04E", metalness: 0.8, roughness: 0.35 }),
      eye: new THREE.MeshBasicMaterial({ color: "#16120F" }),
    }),
    [look.color, look.hat],
  );

  useFrame((_, delta) => {
    const r = root.current;
    if (!r) return;
    r.visible = body.visible;
    if (!body.visible) return;

    // Scripted moves (bot walking, remote smoothing).
    if (body.target) {
      const dx = body.target.x - body.pos.x;
      const dz = body.target.z - body.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.02) {
        const step = Math.min(d, Math.max(1.6 * delta, d * Math.min(1, delta * 6)));
        body.pos.x += (dx / d) * step;
        body.pos.z += (dz / d) * step;
        body.speed = step / Math.max(delta, 1e-3);
        if (d > 0.15) body.yaw = lerpAngle(body.yaw, Math.atan2(dx, dz), 1 - Math.exp(-10 * delta));
        if (body.anim !== "aim") body.anim = "walk";
      } else {
        body.speed = 0;
        if (body.targetYaw !== null) body.yaw = lerpAngle(body.yaw, body.targetYaw, 1 - Math.exp(-8 * delta));
        if (body.anim === "walk") body.anim = "idle";
      }
    }

    r.position.copy(body.pos);
    r.rotation.y = body.yaw;

    const moving = body.anim === "walk" || body.anim === "jog";
    const aiming = body.anim === "aim";
    phase.current += delta * (body.anim === "jog" ? 11 : 7.5) * (moving ? 1 : 0);
    const swing = moving ? Math.sin(phase.current) * (body.anim === "jog" ? 0.7 : 0.45) : 0;
    bend.current += ((aiming ? 1 : 0) - bend.current) * (1 - Math.exp(-6 * delta));
    const b = bend.current;

    legL.current!.rotation.x = swing - b * 0.15;
    legR.current!.rotation.x = -swing + b * 0.35;
    torso.current!.rotation.x = b * 0.95;
    torso.current!.position.y = 0.92 - b * 0.06 + (moving ? Math.abs(Math.cos(phase.current)) * 0.025 : 0);
    // Arms: swing while walking, reach forward along the cue while aiming.
    armL.current!.rotation.x = -swing * 0.8 - b * 1.25;
    armL.current!.rotation.z = 0.08 + b * 0.25;
    armR.current!.rotation.x = swing * 0.8 - b * 0.45;
    armR.current!.rotation.z = -0.08 - b * 0.1;
    head.current!.rotation.x = -b * 0.75;
  });

  const hat = look.hat;
  return (
    <group ref={root}>
      {/* Contact shadow */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0]}>
        <circleGeometry args={[0.32, 32]} />
        <meshBasicMaterial color="#000" transparent opacity={0.28} depthWrite={false} />
      </mesh>

      {/* Legs */}
      {[
        [legL, 0.1],
        [legR, -0.1],
      ].map(([ref, x]) => (
        <group key={x as number} ref={ref as React.RefObject<THREE.Group>} position={[x as number, 0.9, 0]}>
          <mesh position={[0, -0.24, 0]} material={mats.pants} castShadow>
            <capsuleGeometry args={[0.075, 0.36, 6, 12]} />
          </mesh>
          <mesh position={[0, -0.64, 0.01]} material={mats.pants} castShadow>
            <capsuleGeometry args={[0.062, 0.34, 6, 12]} />
          </mesh>
          <mesh position={[0, -0.86, 0.05]} material={mats.shoe} castShadow>
            <boxGeometry args={[0.11, 0.07, 0.25]} />
          </mesh>
        </group>
      ))}

      {/* Torso pivots at the hips */}
      <group ref={torso} position={[0, 0.92, 0]}>
        <mesh position={[0, 0.3, 0]} material={mats.shirt} castShadow>
          <capsuleGeometry args={[0.17, 0.32, 8, 16]} />
        </mesh>
        <mesh position={[0, 0.27, 0.02]} material={mats.vest} castShadow scale={[1.04, 1, 0.92]}>
          <capsuleGeometry args={[0.172, 0.22, 8, 16]} />
        </mesh>
        <mesh position={[0, 0.02, 0]} material={mats.pants}>
          <cylinderGeometry args={[0.17, 0.165, 0.1, 20]} />
        </mesh>

        {/* Arms pivot at the shoulders */}
        {[
          [armL, 0.24],
          [armR, -0.24],
        ].map(([ref, x]) => (
          <group key={x as number} ref={ref as React.RefObject<THREE.Group>} position={[x as number, 0.5, 0]}>
            <mesh position={[0, -0.16, 0]} material={mats.shirt} castShadow>
              <capsuleGeometry args={[0.058, 0.22, 6, 12]} />
            </mesh>
            <mesh position={[0, -0.43, 0]} material={mats.shirt} castShadow>
              <capsuleGeometry args={[0.05, 0.2, 6, 12]} />
            </mesh>
            <mesh position={[0, -0.6, 0]} material={mats.skin}>
              <sphereGeometry args={[0.048, 12, 10]} />
            </mesh>
          </group>
        ))}

        <group ref={head} position={[0, 0.66, 0]}>
          <mesh position={[0, -0.06, 0]} material={mats.skin}>
            <cylinderGeometry args={[0.05, 0.06, 0.09, 12]} />
          </mesh>
          <mesh position={[0, 0.07, 0]} material={mats.skin} castShadow>
            <sphereGeometry args={[0.12, 24, 18]} />
          </mesh>
          {[-0.042, 0.042].map((x) => (
            <mesh key={x} position={[x, 0.085, 0.108]} material={mats.eye}>
              <sphereGeometry args={[0.013, 8, 6]} />
            </mesh>
          ))}
          {hat === "cap" && (
            <group position={[0, 0.12, 0]}>
              <mesh material={mats.hat} castShadow>
                <sphereGeometry args={[0.126, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
              </mesh>
              <mesh position={[0, 0.005, 0.12]} rotation-x={0.12} material={mats.hat}>
                <boxGeometry args={[0.2, 0.012, 0.12]} />
              </mesh>
            </group>
          )}
          {hat === "fedora" && (
            <group position={[0, 0.15, 0]}>
              <mesh material={mats.hat} castShadow>
                <cylinderGeometry args={[0.1, 0.12, 0.13, 20]} />
              </mesh>
              <mesh position={[0, -0.06, 0]} material={mats.hat}>
                <cylinderGeometry args={[0.21, 0.21, 0.012, 28]} />
              </mesh>
              <mesh position={[0, -0.035, 0]} material={mats.band}>
                <cylinderGeometry args={[0.122, 0.122, 0.025, 20]} />
              </mesh>
            </group>
          )}
          {hat === "beanie" && (
            <group position={[0, 0.1, 0]}>
              <mesh material={mats.hat} castShadow scale={[1, 1.15, 1]}>
                <sphereGeometry args={[0.13, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
              </mesh>
              <mesh material={mats.hat}>
                <torusGeometry args={[0.125, 0.022, 8, 24]} />
              </mesh>
            </group>
          )}
          {hat === "crown" && (
            <group position={[0, 0.2, 0]}>
              <mesh material={mats.hat} castShadow>
                <cylinderGeometry args={[0.1, 0.1, 0.06, 20, 1, true]} />
              </mesh>
              {Array.from({ length: 6 }, (_, i) => (
                <mesh key={i} material={mats.hat} position={[Math.cos((i / 6) * Math.PI * 2) * 0.095, 0.05, Math.sin((i / 6) * Math.PI * 2) * 0.095]}>
                  <coneGeometry args={[0.02, 0.05, 6]} />
                </mesh>
              ))}
            </group>
          )}
        </group>
      </group>

      {showTag && name && (
        <NameTag name={name} />
      )}
    </group>
  );
}

function lerpAngle(a: number, b: number, t: number): number {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}

/** Pill-shaped name label drawn to a canvas, always facing the camera. */
function NameTag({ name }: { name: string }) {
  const { map, aspect } = useMemo(() => {
    const c = document.createElement("canvas");
    const g = c.getContext("2d")!;
    const font = '600 44px "Instrument Sans", "Helvetica Neue", Arial, sans-serif';
    g.font = font;
    const w = Math.ceil(g.measureText(name).width) + 56;
    c.width = w;
    c.height = 72;
    g.font = font;
    g.fillStyle = "rgba(7,26,51,0.85)";
    g.beginPath();
    g.roundRect(2, 2, w - 4, 68, 34);
    g.fill();
    g.strokeStyle = "rgba(201,160,78,0.8)";
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = "#F3EEE2";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(name, w / 2, 38);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return { map: t, aspect: w / 72 };
  }, [name]);
  return (
    <sprite position={[0, 2.05, 0]} scale={[0.16 * aspect, 0.16, 1]} renderOrder={5}>
      <spriteMaterial map={map} transparent depthWrite={false} />
    </sprite>
  );
}
