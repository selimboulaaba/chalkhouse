"use client";

import { Environment, Lightformer } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { Suspense, useMemo, useRef } from "react";
import * as THREE from "three";
import { ROOM } from "../core/constants";
import type { ShadowQuality } from "@/lib/settings";
import { cursed, mood } from "./items/mood";
import { Furniture } from "./room/Furniture";
import { BAR, DARTBOARD, JUKEBOX_FRONT, LOUNGE, TABLE_RUG } from "./room/layout";
import { roomMaterials } from "./room/materials";
import { RoomPhysics } from "./room/RoomPhysics";
import { floorTexture, walnutTexture } from "./textures";

const LAMP_Y = 1.78;
/** The ceiling beams hang this far below the ceiling (see Furniture.tsx). */
const BULB_GLOW = 6;
const WARM = new THREE.Color("#FFB870");
const NEON = new THREE.Color("#6FB4FF");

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

/** The room: floor, ceiling, table lamp and lights. Furniture and props live in ./room. */
const SHADOW_MAP: Record<ShadowQuality, number> = { off: 0, low: 512, medium: 1024, high: 2048 };

export function Hall({ shadows = "medium", roomDetail = true }: { shadows?: ShadowQuality; roomDetail?: boolean }) {
  const mats = useMemo(() => {
    const floor = floorTexture();
    const walnut = walnutTexture();
    return {
      floor: new THREE.MeshStandardMaterial({ map: floor, roughness: 0.55, metalness: 0 }),
      trim: new THREE.MeshStandardMaterial({ color: "#C9A04E", metalness: 1, roughness: 0.35 }),
      walnut: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.35, clearcoat: 0.7 }),
      shade: new THREE.MeshStandardMaterial({ color: "#E8432C", roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }),
      bulb: new THREE.MeshStandardMaterial({ color: "#FFF4DC", emissive: "#FFE6B8", emissiveIntensity: BULB_GLOW }),
      ceiling: new THREE.MeshStandardMaterial({ color: "#101012", roughness: 1 }),
      felt: new THREE.MeshStandardMaterial({ color: "#4A1712", roughness: 0.9 }),
    };
  }, []);

  const lamp = useRef<THREE.Group>(null);
  const lights = useRef<THREE.Group>(null);
  const lit = useRef(true);
  useFrame(({ scene, camera }, dt) => {
    // The victim can barely see; the attacker gets a dim room, enough to enjoy it.
    const target = cursed("blackout", "me") ? 1 : cursed("blackout", "other") ? 0.6 : 0;
    mood.dark += (target - mood.dark) * (1 - Math.exp(-(target > mood.dark ? 7 : 2.5) * dt));
    if (target === 0 && mood.dark < 0.002) mood.dark = 0;
    const normal = mood.dark === 0 && mood.flash === 0;
    if (lights.current && !(normal && lit.current)) applyMood(lights.current, scene, mats.bulb);
    lit.current = normal;
    // Leaning far over the table can put your eyes inside the shade.
    if (lamp.current) lamp.current.visible = !(camera.position.y > LAMP_Y - 0.3 && Math.abs(camera.position.x) < 1.15 && Math.abs(camera.position.z) < 0.45);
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
          position={[0, LAMP_Y - 0.05, 0]}
          angle={1.05}
          penumbra={0.75}
          intensity={14}
          distance={6}
          decay={1.6}
          color="#FFEBCB"
          userData={{ base: 14, keep: 0 }}
          castShadow={shadows !== "off"}
          // Remount the light when the map size changes so three.js allocates a new shadow map.
          key={shadowSize}
          shadow-mapSize={[shadowSize || 512, shadowSize || 512]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
        />
        {[-0.75, 0.75].map((x) => (
          <spotLight key={x} position={[x, LAMP_Y - 0.05, 0]} angle={0.9} penumbra={1} intensity={5} distance={4} decay={1.8} color="#FFE7C2" userData={{ base: 5, keep: 0 }} />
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
      {/* Rug under the table */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, 0]} material={mats.felt} receiveShadow>
        <planeGeometry args={[TABLE_RUG.w, TABLE_RUG.d]} />
      </mesh>

      {/* Lamp over the table: long shade with three bulbs */}
      <group ref={lamp} position={[0, LAMP_Y, 0]}>
        <mesh material={mats.walnut} position={[0, 0.12, 0]} castShadow={false}>
          <boxGeometry args={[1.9, 0.05, 0.12]} />
        </mesh>
        {[-0.75, 0, 0.75].map((x) => (
          <group key={x} position={[x, 0, 0]}>
            <mesh material={mats.shade}>
              <cylinderGeometry args={[0.1, 0.26, 0.2, 32, 1, true]} />
            </mesh>
            <mesh position={[0, -0.03, 0]} material={mats.bulb}>
              <sphereGeometry args={[0.045, 16, 12]} />
            </mesh>
          </group>
        ))}
        {[-0.85, 0.85].map((x) => (
          <mesh key={x} position={[x, (ROOM.height - LAMP_Y) / 2 + 0.12, 0]} material={mats.trim}>
            <cylinderGeometry args={[0.004, 0.004, ROOM.height - LAMP_Y - 0.2, 6]} />
          </mesh>
        ))}
      </group>

      <Furniture detail={roomDetail} shadows={shadows !== "off"} />
      {/* Its own Suspense: the room shows right away while the physics engine loads. */}
      <Suspense fallback={null}>
        <RoomPhysics shadows={shadows !== "off"} detail={roomDetail} />
      </Suspense>
    </group>
  );
}
