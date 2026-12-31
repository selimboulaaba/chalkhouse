// Reusable item models for things in the air and things bouncing off the table.

import type * as THREE from "three";
import { createItemObject, type ItemModelKind } from "./ItemModel";

const spare = new Map<ItemModelKind, THREE.Group[]>();

export function takeItem(kind: ItemModelKind, shadows: boolean): THREE.Group {
  const g = spare.get(kind)?.pop() ?? createItemObject(kind, shadows);
  g.scale.setScalar(1);
  g.rotation.set(0, 0, 0);
  g.visible = true;
  return g;
}

export function returnItem(kind: ItemModelKind, g: THREE.Group): void {
  g.removeFromParent();
  const list = spare.get(kind);
  if (list) list.push(g);
  else spare.set(kind, [g]);
}
