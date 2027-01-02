// Playing with your fingers. The HUD shows a stick and buttons instead of keys, and its buttons
// send the same actions the keys do, as "press" events on the bus.

import { useEffect } from "react";
import { create } from "zustand";
import { hasTouchScreen } from "@/lib/device";
import type { KeyAction } from "@/lib/settings";
import { bus } from "./events";
import { keep } from "./keep";

/** `on`: the last thing that touched the game was a finger. `shot`: they have shot with the power bar. `crouch`: that button is on. */
export const useTouch = keep("touch", () => create<{ on: boolean; shot: boolean; crouch: boolean }>(() => ({ on: false, shot: false, crouch: false })));

export const isTouch = (): boolean => useTouch.getState().on;

/** A finger or a pen, not a mouse. */
export const byTouch = (e: { pointerType: string }): boolean => e.pointerType === "touch" || e.pointerType === "pen";

export const press = (action: KeyAction, down: boolean): void => bus.emit("press", { action, down });

/** Starts from what the device has, then follows what the player really uses (tablets with a mouse, laptops with a touch screen). */
export function useTouchDetection(): void {
  useEffect(() => {
    const set = (on: boolean) => on !== isTouch() && useTouch.setState({ on });
    set(hasTouchScreen());
    const onPointer = (e: PointerEvent) => set(byTouch(e));
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("pointermove", onPointer, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("pointermove", onPointer, true);
    };
  }, []);
}
