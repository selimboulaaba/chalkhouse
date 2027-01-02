"use client";

import { Environment, Lightformer } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useMemo, useRef } from "react";
import * as THREE from "three";
import { ROOM } from "../core/constants";
import { rt } from "../core/runtime";
import { useGame } from "../core/store";
import { lampHeight, ROOM_TABLES, type TableSpec } from "../core/tables";
import type { ShadowQuality } from "@/lib/settings";
import { cursed, mood } from "./items/mood";
import { Furniture } from "./room/Furniture";
import { BAR, DARTBOARD, JUKEBOX_FRONT, LOUNGE, tableRug } from "./room/layout";
import { roomMaterials } from "./room/materials";
import { RoomPhysics } from "./room/RoomPhysics";
import { floorTexture, walnutTexture } from "./textures";

const BULB_GLOW = 6;
const WARM = new THREE.Color("#FFB870");
const NEON = new THREE.Color("#6FB4FF");

/**
 * The light of the lamp over each table: one main spot, which casts the shadows, and one near each
 * end. `up` is how far above the cloth. The snooker ones sit well above the canopy, or they would
 * burn out the middle of a table that size and leave its corners black.
 */
const LAMP_LIGHT = {
  pool: {
    key: { up: 0.966, angle: 1.05, penumbra: 0.75, intensity: 14, distance: 6, decay: 1.6 },
    side: { x: 0.75, up: 0.966, angle: 0.9, penumbra: 1, intensity: 5, distance: 4, decay: 1.8 },
  },
  snooker: {
    key: { up: 1.7, angle: 0.94, penumbra: 0.16, intensity: 10, distance: 9, decay: 0.5 },
    side: { x: 1.45, up: 1.7, angle: 0.8, penumbra: 0.8, intensity: 3.5, distance: 9, decay: 0.5 },
  },
} as const;
/** One light instead of three has to be this much brighter. */
const FAR_LIGHT = 1.25;
/** Half the size of the snooker canopy at its open bottom, and its height. */
const CANOPY = { x: 1.35, z: 0.36, h: 0.2 };

/** What a light does in a blackout: the share it keeps, or "neon" for the one that takes over. */
type LightRole = { base: number; keep: number; neon?: boolean };

/** Scales every light in the room for the blackout and the camera flash. */
function applyMood(lights: THREE.Group, scene: THREE.Scene, bulb: THREE.MeshStandardMaterial): void {
  const { dark, flash } = mood;
  for (const l of lights.children) {
    if (!(l instanceof THREE.Light)) continue;
    const { base, keep, neon } = l.userData as LightRole;
    l.intensity = base * (1 - dark * (1 - keep));
    if (l instanceof THREE.HemisphereLight) l.intensity += flash * 2.2;
    if (neon && l instanceof THREE.PointLight) {
      l.color.lerpColors(WARM, NEON, dark);
      l.intensity = THREE.MathUtils.lerp(base, 9, dark);
      l.distance = THREE.MathUtils.lerp(5, 9, dark);
    }
  }
  scene.environmentIntensity = 1 - dark * 0.88;
  bulb.emissiveIntensity = BULB_GLOW * (1 - dark * 0.985);
  const room = roomMaterials();
  (room.warmGlow as THREE.MeshStandardMaterial).emissiveIntensity = 3 * (1 - dark * 0.97);
  (room.shadeFabric as THREE.MeshStandardMaterial).emissiveIntensity = 0.55 * (1 - dark * 0.97);
}

type LampMats = Record<"canopy" | "walnut" | "bulb" | "shade" | "trim", THREE.Material>;

/** Lamp over a table: three shades on a bar, or one long canopy for snooker. */
function Lamp({ spec, z, mats }: { spec: TableSpec; z: number; mats: LampMats }) {
  const { lampX } = spec;
  const lampY = lampHeight(spec);
  const canopy = useMemo(
    () =>
      new THREE.CylinderGeometry(0.75 * Math.SQRT2, Math.SQRT2, CANOPY.h, 4, 1, true)
        .rotateY(Math.PI / 4)
        .scale(CANOPY.x, 1, CANOPY.z),
    [],
  );

  const lamp = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    // Leaning far over the table can put your eyes inside the shade.
    if (lamp.current) lamp.current.visible = !(camera.position.y > lampY - 0.3 && Math.abs(camera.position.x) < lampX + 0.4 && Math.abs(camera.position.z - z) < 0.45);
  });
  return (
    <group ref={lamp} position={[0, lampY, 0]}>
      {spec.kind === "snooker" ? (
        <>
          {/* Four flat sides, sloping in towards the top */}
          <mesh material={mats.canopy} geometry={canopy} />
          <mesh material={mats.walnut} position={[0, CANOPY.h / 2, 0]}>
            <boxGeometry args={[CANOPY.x * 1.5, 0.03, CANOPY.z * 1.5]} />
          </mesh>
          <mesh material={mats.bulb} position={[0, 0, 0]} rotation-x={Math.PI / 2}>
            <planeGeometry args={[CANOPY.x * 1.7, CANOPY.z * 1.5]} />
          </mesh>
        </>
      ) : (
        <>
          <mesh material={mats.walnut} position={[0, 0.12, 0]} castShadow={false}>
            <boxGeometry args={[lampX * 2 + 0.4, 0.05, 0.12]} />
          </mesh>
          {[-lampX, 0, lampX].map((x) => (
            <group key={x} position={[x, 0, 0]}>
              <mesh material={mats.shade}>
                <cylinderGeometry args={[0.1, 0.26, 0.2, 32, 1, true]} />
              </mesh>
              <mesh position={[0, -0.03, 0]} material={mats.bulb}>
                <sphereGeometry args={[0.045, 16, 12]} />
              </mesh>
            </group>
          ))}
        </>
      )}
      {[-lampX - 0.1, lampX + 0.1].map((x) => (
        <mesh key={x} position={[x, (ROOM.height - lampY) / 2 + 0.12, 0]} material={mats.trim}>
          <cylinderGeometry args={[0.004, 0.004, ROOM.height - lampY - 0.2, 6]} />
        </mesh>
      ))}
    </group>
  );
}

/** The room: floor, ceiling, table lamps and lights. Furniture and props live in ./room. */
const SHADOW_MAP: Record<ShadowQuality, number> = { off: 0, low: 512, medium: 1024, high: 2048 };

export function Hall({ shadows = "medium", roomDetail = true }: { shadows?: ShadowQuality; roomDetail?: boolean }) {
  const at = useGame((s) => s.table);
  const { spec: table, z: tableZ } = ROOM_TABLES[at] ?? ROOM_TABLES[0];
  const { key, side } = LAMP_LIGHT[table.kind];
  const mats = useMemo(() => {
    const floor = floorTexture();
    const walnut = walnutTexture();
    return {
      floor: new THREE.MeshStandardMaterial({ map: floor, roughness: 0.55, metalness: 0 }),
      trim: new THREE.MeshStandardMaterial({ color: "#C9A04E", metalness: 1, roughness: 0.35 }),
      walnut: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.35, clearcoat: 0.7 }),
      shade: new THREE.MeshStandardMaterial({ color: "#E8432C", roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }),
      canopy: new THREE.MeshStandardMaterial({ color: "#E8432C", roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide, flatShading: true }),
      bulb: new THREE.MeshStandardMaterial({ color: "#FFF4DC", emissive: "#FFE6B8", emissiveIntensity: BULB_GLOW }),
      ceiling: new THREE.MeshStandardMaterial({ color: "#101012", roughness: 1 }),
      felt: new THREE.MeshStandardMaterial({ color: "#4A1712", roughness: 0.9 }),
    };
  }, []);

  const lights = useRef<THREE.Group>(null);
  const lit = useRef(true);
  useFrame(({ scene }, dt) => {
    // The victim can barely see; whoever else is at this table gets a dim room, enough to enjoy it.
    const out = useGame.getState().game?.curses.some((c) => c.kind === "blackout");
    const target = !out ? 0 : cursed("blackout", rt.me) ? 1 : 0.6;
    mood.dark += (target - mood.dark) * (1 - Math.exp(-(target > mood.dark ? 7 : 2.5) * dt));
    if (target === 0 && mood.dark < 0.002) mood.dark = 0;
    const normal = mood.dark === 0 && mood.flash === 0;
    if (lights.current && !(normal && lit.current)) applyMood(lights.current, scene, mats.bulb);
    lit.current = normal;
  });

  const shadowSize = SHADOW_MAP[shadows];
  const { halfX, halfZ, height } = ROOM;

  return (
    <group name="hall">
      <Environment resolution={128} frames={1}>
        {/* Lamp strip reflections on the balls, plus a faint warm room bounce. */}
        <Lightformer form="rect" intensity={6} color="#FFF1D6" position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={[3, 0.5, 1]} />
        <Lightformer form="rect" intensity={0.6} color="#E7A866" position={[0, 1.5, -6]} scale={[12, 2, 1]} />
        <Lightformer form="rect" intensity={0.4} color="#A0A0AA" position={[6, 1.5, 0]} rotation-y={-Math.PI / 2} scale={[10, 2, 1]} />
      </Environment>

      <group ref={lights}>
        <hemisphereLight args={["#C6C4C4", "#5A4030", 1.25]} userData={{ base: 1.25, keep: roomDetail ? 0.14 : 0.3 }} />
        <ambientLight intensity={0.12} color="#CFCDD0" userData={{ base: 0.12, keep: 0.9 }} />
        {/* Key: the table lamp. */}
        <spotLight
          position={[0, table.height + key.up, tableZ]}
          target-position={[0, 0, tableZ]}
          onUpdate={(l) => l.target.updateMatrixWorld()}
          angle={key.angle}
          penumbra={key.penumbra}
          intensity={key.intensity}
          distance={key.distance}
          decay={key.decay}
          color="#FFEBCB"
          userData={{ base: key.intensity, keep: 0 }}
          castShadow={shadows !== "off"}
          // Remount the light when the map size changes so three.js allocates a new shadow map.
          key={shadowSize}
          shadow-mapSize={[shadowSize || 512, shadowSize || 512]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
        />
        {[-1, 1].map((end) => (
          <spotLight
            key={end}
            position={[end * side.x, table.height + side.up, tableZ]}
            // Straight down: a spot aims at the middle of the room by default.
            target-position={[end * side.x * (table.kind === "snooker" ? 1 : 0), 0, tableZ]}
            // The target is not in the scene, so nobody else updates it.
            onUpdate={(l) => l.target.updateMatrixWorld()}
            angle={side.angle}
            penumbra={side.penumbra}
            intensity={side.intensity}
            distance={side.distance}
            decay={side.decay}
            color="#FFE7C2"
            userData={{ base: side.intensity, keep: 0 }}
          />
        ))}
        {/* The tables you aren't at get one plain light each. Their number never changes: see below. */}
        {ROOM_TABLES.map(({ spec, z }, i) => ({ light: LAMP_LIGHT[spec.kind].key, spec, z, i }))
          .filter(({ i }) => i !== at)
          .map(({ light, spec, z }, n) => (
            <spotLight
              key={`far${n}`}
              position={[0, spec.height + light.up, z]}
              target-position={[0, 0, z]}
              onUpdate={(l) => l.target.updateMatrixWorld()}
              angle={light.angle}
              penumbra={light.penumbra}
              intensity={light.intensity * FAR_LIGHT}
              distance={light.distance}
              decay={light.decay}
              color="#FFEBCB"
              userData={{ base: light.intensity * FAR_LIGHT, keep: 0.25 }}
            />
          ))}
        {/* Practicals: bar pendants, lounge lamp, jukebox, cue rack, back wall and dartboard. */}
        <pointLight position={[BAR.x - 0.3, 2.05, BAR.z]} intensity={5} distance={5.5} decay={1.6} color="#FFB870" userData={{ base: 5, keep: 0.06 }} />
        <pointLight position={[LOUNGE.lamp.x + 0.35, 1.7, LOUNGE.lamp.z + 0.35]} intensity={4.5} distance={5} decay={1.6} color="#FFB870" userData={{ base: 4.5, keep: 0.06 }} />
        <pointLight position={[JUKEBOX_FRONT.x + 0.5, 1.5, JUKEBOX_FRONT.z - 0.5]} intensity={3} distance={4} decay={1.6} color="#FFA65C" userData={{ base: 3, keep: 0.06 }} />
        <pointLight position={[-halfX + 1.1, 2.4, 0.3]} intensity={5} distance={5} decay={1.5} color="#FFC890" userData={{ base: 5, keep: 0.06 }} />
        {/* Dark without room details, not gone: another number of lights means compiling every shader again, a freeze of seconds. */}
        <pointLight position={[0, 2.25, -halfZ + 0.45]} intensity={roomDetail ? 3 : 0} distance={5} decay={1.6} color="#FFB870" userData={{ base: roomDetail ? 3 : 0, keep: 0.06, neon: roomDetail }} />
        <pointLight position={[DARTBOARD.x + 0.4, 2.4, halfZ - 0.9]} intensity={roomDetail ? 3.5 : 0} distance={4.5} decay={1.6} color="#FFD9A0" userData={{ base: roomDetail ? 3.5 : 0, keep: 0.06 }} />
      </group>

      {/* Floor and ceiling */}
      <mesh rotation-x={-Math.PI / 2} material={mats.floor} receiveShadow>
        <planeGeometry args={[halfX * 2, halfZ * 2]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position={[0, height, 0]} material={mats.ceiling}>
        <planeGeometry args={[halfX * 2, halfZ * 2]} />
      </mesh>
      {ROOM_TABLES.map(({ spec, z }) => (
        <group key={z} position={[0, 0, z]}>
          {/* Rug under the table */}
          <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, 0]} material={mats.felt} receiveShadow>
            <planeGeometry args={[tableRug(spec).w, tableRug(spec).d]} />
          </mesh>
          <Lamp spec={spec} z={z} mats={mats} />
        </group>
      ))}

      <Furniture detail={roomDetail} shadows={shadows !== "off"} />
      {/* Its own Suspense: the room shows right away while the physics engine loads. */}
      <Suspense fallback={null}>
        <RoomPhysics shadows={shadows !== "off"} detail={roomDetail} />
      </Suspense>
    </group>
  );
}
