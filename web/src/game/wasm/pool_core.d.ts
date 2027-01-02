/* tslint:disable */
/* eslint-disable */

export class PoolGame {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Applies a shot with the rules. `knocks_json` is a `Knock` array in order of `step`: things
     * thrown at the rolling balls. Returns `{outcome, events, duration}` JSON;
     * frames are fetched afterwards with `frames()`.
     */
    applyShot(angle: number, power: number, spin_x: number, spin_y: number, knocks_json: string): string;
    /**
     * `ItemUse` JSON the bot wants to play against the current shooter, or undefined.
     */
    botItem(level: string, seed: number): string | undefined;
    /**
     * `level`: "easy" | "medium" | "hard". Returns `{place, shot}` JSON without applying it.
     */
    botMove(level: string, seed: number): string;
    canPlaceCue(x: number, z: number): boolean;
    /**
     * Frames from the last shot, see `FRAME_STRIDE`.
     */
    frames(): Float32Array;
    /**
     * Why `seat` can't use `item` now, or undefined if it can.
     */
    itemProblem(seat: number, item: string): string | undefined;
    /**
     * Replaces the state with an authoritative one from the server.
     */
    loadState(json: string): void;
    constructor();
    placeCue(x: number, z: number): void;
    predictAim(angle: number): string;
    /**
     * Fresh rack with sabotage allowed or not, for seat `breaker` to break. `rules`: see `Rules::as_str`.
     */
    resetRack(sabotage: boolean, rules: string, breaker: number): void;
    reset(): void;
    /**
     * `Rewards` JSON for a finished rack; `percent` scales it (100 = online).
     */
    rewardsJson(seat: number, percent: number): string;
    /**
     * Physics only, no rules — used for previews.
     */
    simulateOnly(angle: number, power: number, spin_x: number, spin_y: number): string;
    stateJson(): string;
    /**
     * The table a game is played on.
     */
    tableJson(rules: string): string;
    /**
     * Uses an item (`ItemUse` JSON). Returns `{outcome, events, duration}` JSON; for
     * shocks, `frames()` then has the playback (otherwise it is empty).
     */
    useItem(use_json: string): string;
}

export function frameStride(): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_poolgame_free: (a: number, b: number) => void;
    readonly frameStride: () => number;
    readonly poolgame_applyShot: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => [number, number, number, number];
    readonly poolgame_botItem: (a: number, b: number, c: number, d: number) => [number, number];
    readonly poolgame_botMove: (a: number, b: number, c: number, d: number) => [number, number, number, number];
    readonly poolgame_canPlaceCue: (a: number, b: number, c: number) => number;
    readonly poolgame_frames: (a: number) => [number, number];
    readonly poolgame_itemProblem: (a: number, b: number, c: number, d: number) => [number, number];
    readonly poolgame_loadState: (a: number, b: number, c: number) => [number, number];
    readonly poolgame_new: () => number;
    readonly poolgame_placeCue: (a: number, b: number, c: number) => [number, number];
    readonly poolgame_predictAim: (a: number, b: number) => [number, number, number, number];
    readonly poolgame_reset: (a: number) => void;
    readonly poolgame_resetRack: (a: number, b: number, c: number, d: number, e: number) => void;
    readonly poolgame_rewardsJson: (a: number, b: number, c: number) => [number, number, number, number];
    readonly poolgame_simulateOnly: (a: number, b: number, c: number, d: number, e: number) => [number, number, number, number];
    readonly poolgame_stateJson: (a: number) => [number, number, number, number];
    readonly poolgame_tableJson: (a: number, b: number, c: number) => [number, number, number, number];
    readonly poolgame_useItem: (a: number, b: number, c: number) => [number, number, number, number];
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
