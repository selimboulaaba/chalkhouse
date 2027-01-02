"use client";
/* eslint-disable react-hooks/immutability -- a canvas texture is redrawn in place. */

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { ROOM } from "../core/constants";
import { signOf, useHall } from "../core/hallStore";
import { lampHeight, type TableSpec } from "../core/tables";

const FONT = '"Instrument Sans", "Helvetica Neue", Arial, sans-serif';
const SIZE = { w: 768, h: 200 };
/** Meters. */
const WIDTH = 1.9;

function draw(c: HTMLCanvasElement, title: string, text: string, open: boolean): void {
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, SIZE.w, SIZE.h);
  g.fillStyle = "rgba(20,20,22,0.9)";
  g.beginPath();
  g.roundRect(3, 3, SIZE.w - 6, SIZE.h - 6, 30);
  g.fill();
  g.strokeStyle = open ? "#E8432C" : "rgba(245,245,246,0.3)";
  g.lineWidth = open ? 6 : 3;
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#F5F5F6";
  g.font = `700 72px ${FONT}`;
  g.fillText(title, SIZE.w / 2, 70, SIZE.w - 56);
  g.fillStyle = open ? "#FFB7A8" : "#C4C4CB";
  g.font = `600 54px ${FONT}`;
  g.fillText(text, SIZE.w / 2, 142, SIZE.w - 56);
}

/** Over the lamp: what is played here and whether there is a place left. Turns to whoever looks. */
export function TableSign({ table, spec }: { table: number; spec: TableSpec }) {
  const info = useHall((s) => s.tables[table]);
  useHall((s) => s.people); // names
  const { title, text } = signOf(info);
  const open = info.stage === "free" || info.stage === "waiting";
  const { canvas, map } = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = SIZE.w;
    canvas.height = SIZE.h;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return { canvas, map };
  }, []);
  useEffect(() => () => map.dispose(), [map]);
  useEffect(() => {
    draw(canvas, title, text, open);
    map.needsUpdate = true;
  }, [canvas, map, title, text, open]);
  const y = (lampHeight(spec) + 0.15 + ROOM.height) / 2 + 0.1;
  return (
    <sprite position={[0, y, 0]} scale={[WIDTH, (WIDTH * SIZE.h) / SIZE.w, 1]}>
      <spriteMaterial map={map} transparent depthWrite={false} toneMapped={false} fog={false} />
    </sprite>
  );
}
