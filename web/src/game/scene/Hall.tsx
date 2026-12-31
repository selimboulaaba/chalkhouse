"use client";

import { Environment, Lightformer } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";
import { ROOM, TABLE_H, TABLE_L } from "../core/constants";
import { useGame } from "../core/store";
import { floorTexture, plasterTexture, walnutTexture } from "./textures";

const LAMP_Y = 1.78;

/** The room: floor, walls with wainscot, bar, cue rack, scoreboard, lamp and lights. */
export function Hall({ quality = "high" }: { quality?: "low" | "medium" | "high" }) {
  const mats = useMemo(() => {
    const floor = floorTexture();
    const plaster = plasterTexture();
    const walnut = walnutTexture();
    return {
      floor: new THREE.MeshStandardMaterial({ map: floor, roughness: 0.55, metalness: 0 }),
      wall: new THREE.MeshStandardMaterial({ map: plaster, roughness: 0.95 }),
      wainscot: new THREE.MeshStandardMaterial({ map: walnut, roughness: 0.6, color: "#a88f7e" }),
      trim: new THREE.MeshStandardMaterial({ color: "#C9A04E", metalness: 1, roughness: 0.35 }),
      walnut: new THREE.MeshPhysicalMaterial({ map: walnut, roughness: 0.35, clearcoat: 0.7 }),
      shade: new THREE.MeshStandardMaterial({ color: "#14351F", roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }),
      bulb: new THREE.MeshStandardMaterial({ color: "#FFF4DC", emissive: "#FFE6B8", emissiveIntensity: 6 }),
      sconce: new THREE.MeshStandardMaterial({ color: "#FFE2B0", emissive: "#FFB866", emissiveIntensity: 3 }),
      ceiling: new THREE.MeshStandardMaterial({ color: "#0B1626", roughness: 1 }),
      felt: new THREE.MeshStandardMaterial({ color: "#3A1F14", roughness: 0.9 }),
      glass: new THREE.MeshPhysicalMaterial({ color: "#7FA36A", roughness: 0.1, transmission: 0.6, thickness: 0.02, transparent: true }),
      amber: new THREE.MeshPhysicalMaterial({ color: "#B8742C", roughness: 0.1, transmission: 0.5, thickness: 0.02, transparent: true }),
      ivory: new THREE.MeshStandardMaterial({ color: "#F3EEE2", roughness: 0.4 }),
    };
  }, []);

  // The lamp hangs between the overhead camera and the cloth: hide it in that view.
  const lamp = useRef<THREE.Group>(null);
  useFrame(() => {
    const s = useGame.getState();
    if (lamp.current) lamp.current.visible = !(s.overview || s.control === "placing");
  });

  const shadowSize = quality === "high" ? 2048 : quality === "medium" ? 1024 : 512;
  const { halfX, halfZ, height } = ROOM;

  return (
    <group name="hall">
      <Environment resolution={128} frames={1}>
        {/* Lamp strip reflections on the balls, plus a faint warm room bounce. */}
        <Lightformer form="rect" intensity={6} color="#FFF1D6" position={[0, 4, 0]} rotation-x={Math.PI / 2} scale={[3, 0.5, 1]} />
        <Lightformer form="rect" intensity={0.6} color="#E7A866" position={[0, 1.5, -6]} scale={[12, 2, 1]} />
        <Lightformer form="rect" intensity={0.4} color="#6C8DBA" position={[6, 1.5, 0]} rotation-y={-Math.PI / 2} scale={[10, 2, 1]} />
      </Environment>

      <hemisphereLight args={["#56709A", "#2A1A0E", 0.9]} />
      <ambientLight intensity={0.12} color="#9CC3EE" />
      {/* Key: the table lamp. */}
      <spotLight
        position={[0, LAMP_Y - 0.05, 0]}
        angle={1.05}
        penumbra={0.75}
        intensity={14}
        distance={6}
        decay={1.6}
        color="#FFEBCB"
        castShadow
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      {[-0.75, 0.75].map((x) => (
        <spotLight key={x} position={[x, LAMP_Y - 0.05, 0]} angle={0.9} penumbra={1} intensity={5} distance={4} decay={1.8} color="#FFE7C2" />
      ))}
      {/* Warm practicals along the walls. */}
      {[-3.5, 0, 3.5].map((x) => (
        <pointLight key={x} position={[x, 2.2, -halfZ + 0.35]} intensity={4} distance={6} decay={1.6} color="#FFB870" />
      ))}
      <pointLight position={[halfX - 0.5, 2.1, 1.5]} intensity={3.5} distance={6} decay={2} color="#FFB870" />

      {/* Floor and ceiling */}
      <mesh rotation-x={-Math.PI / 2} material={mats.floor} receiveShadow>
        <planeGeometry args={[halfX * 2, halfZ * 2]} />
      </mesh>
      <mesh rotation-x={Math.PI / 2} position={[0, height, 0]} material={mats.ceiling}>
        <planeGeometry args={[halfX * 2, halfZ * 2]} />
      </mesh>
      {/* Rug under the table */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, 0]} material={mats.felt} receiveShadow>
        <planeGeometry args={[TABLE_L + 2.4, 3.6]} />
      </mesh>

      {/* Walls with walnut wainscot and a brass chair rail */}
      {(
        [
          [0, -halfZ, 0, halfX * 2],
          [0, halfZ, Math.PI, halfX * 2],
          [-halfX, 0, Math.PI / 2, halfZ * 2],
          [halfX, 0, -Math.PI / 2, halfZ * 2],
        ] as const
      ).map(([x, z, ry, w], i) => (
        <group key={i} position={[x, 0, z]} rotation-y={ry}>
          <mesh position={[0, height / 2, 0]} material={mats.wall} receiveShadow>
            <planeGeometry args={[w, height]} />
          </mesh>
          <mesh position={[0, 0.5, 0.02]} material={mats.wainscot} receiveShadow>
            <boxGeometry args={[w, 1.0, 0.04]} />
          </mesh>
          <mesh position={[0, 1.02, 0.045]} material={mats.trim}>
            <boxGeometry args={[w, 0.03, 0.02]} />
          </mesh>
          <mesh position={[0, 0.06, 0.05]} material={mats.walnut}>
            <boxGeometry args={[w, 0.12, 0.03]} />
          </mesh>
        </group>
      ))}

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

      {/* Wall sconces */}
      {[-3.5, 0, 3.5].map((x) => (
        <group key={x} position={[x, 2.2, -halfZ + 0.08]}>
          <mesh material={mats.trim}>
            <boxGeometry args={[0.06, 0.18, 0.06]} />
          </mesh>
          <mesh position={[0, 0.06, 0.1]} material={mats.sconce}>
            <cylinderGeometry args={[0.07, 0.05, 0.16, 20, 1, true]} />
          </mesh>
        </group>
      ))}

      <CueRack position={[-halfX + 0.06, 0, -1.2]} rotationY={Math.PI / 2} mats={mats} />
      <Bar position={[halfX - 0.45, 0, 1.2]} mats={mats} />
      <Scoreboard position={[0, 1.95, -halfZ + 0.05]} mats={mats} />
      {[-1.2, -0.2].map((z) => (
        <Stool key={z} position={[halfX - 1.15, 0, z + 2.0]} mats={mats} />
      ))}
      <mesh position={[0, TABLE_H, 0]} visible={false} />
    </group>
  );
}

type Mats = Record<string, THREE.Material>;

function CueRack({ position, rotationY, mats }: { position: [number, number, number]; rotationY: number; mats: Mats }) {
  const woods = ["#5A3A24", "#16120F", "#D9B98A", "#5A3A24", "#16120F", "#D9B98A"];
  return (
    <group position={position} rotation-y={rotationY}>
      <mesh position={[0, 1.45, 0.03]} material={mats.walnut}>
        <boxGeometry args={[1.1, 0.07, 0.08]} />
      </mesh>
      <mesh position={[0, 0.25, 0.05]} material={mats.walnut}>
        <boxGeometry args={[1.1, 0.08, 0.12]} />
      </mesh>
      {woods.map((c, i) => (
        <mesh key={i} position={[-0.45 + i * 0.18, 0.95, 0.08]} rotation-z={0.02}>
          <cylinderGeometry args={[0.0065, 0.014, 1.45, 10]} />
          <meshPhysicalMaterial color={c} roughness={0.3} clearcoat={1} />
        </mesh>
      ))}
    </group>
  );
}

function Bar({ position, mats }: { position: [number, number, number]; mats: Mats }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.53, 0]} material={mats.walnut} castShadow receiveShadow>
        <boxGeometry args={[0.6, 1.06, 2.8]} />
      </mesh>
      <mesh position={[-0.02, 1.08, 0]} material={mats.walnut}>
        <boxGeometry args={[0.72, 0.04, 2.9]} />
      </mesh>
      <mesh position={[-0.32, 0.12, 0]} material={mats.trim}>
        <cylinderGeometry args={[0.015, 0.015, 2.8, 8]} />
      </mesh>
      {/* Back shelf with bottles */}
      <mesh position={[0.36, 1.6, 0]} material={mats.walnut}>
        <boxGeometry args={[0.18, 0.03, 2.6]} />
      </mesh>
      {Array.from({ length: 9 }, (_, i) => (
        <mesh key={i} position={[0.36, 1.74, -1.1 + i * 0.27]} material={i % 3 === 0 ? mats.amber : mats.glass}>
          <cylinderGeometry args={[0.035, 0.04, 0.26, 12]} />
        </mesh>
      ))}
    </group>
  );
}

function Scoreboard({ position, mats }: { position: [number, number, number]; mats: Mats }) {
  return (
    <group position={position}>
      <mesh material={mats.walnut}>
        <boxGeometry args={[1.6, 0.42, 0.04]} />
      </mesh>
      {[-0.1, 0.1].map((y, row) => (
        <group key={y}>
          <mesh position={[0, y, 0.04]} rotation-z={Math.PI / 2} material={mats.trim}>
            <cylinderGeometry args={[0.004, 0.004, 1.5, 6]} />
          </mesh>
          {Array.from({ length: 10 }, (_, i) => (
            <mesh key={i} position={[-0.68 + i * 0.07 + (i >= (row ? 3 : 6) ? 0.55 : 0), y, 0.04]} rotation-z={Math.PI / 2} material={i % 5 === 4 ? mats.trim : mats.ivory}>
              <cylinderGeometry args={[0.024, 0.024, 0.05, 14]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

function Stool({ position, mats }: { position: [number, number, number]; mats: Mats }) {
  return (
    <group position={position}>
      <mesh position={[0, 0.74, 0]} material={mats.felt} castShadow>
        <cylinderGeometry args={[0.2, 0.18, 0.08, 24]} />
      </mesh>
      <mesh position={[0, 0.37, 0]} material={mats.trim}>
        <cylinderGeometry args={[0.025, 0.025, 0.7, 8]} />
      </mesh>
      <mesh position={[0, 0.25, 0]} rotation-x={Math.PI / 2} material={mats.trim}>
        <torusGeometry args={[0.15, 0.01, 6, 24]} />
      </mesh>
      <mesh position={[0, 0.02, 0]} material={mats.trim}>
        <cylinderGeometry args={[0.2, 0.22, 0.03, 24]} />
      </mesh>
    </group>
  );
}
