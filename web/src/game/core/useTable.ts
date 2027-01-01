import { useGame } from "./store";
import { tableFor, type TableSpec } from "./tables";

/** The table in the room, for components. */
export const useTable = (): TableSpec => useGame((s) => tableFor(s.rules));
