// Cross-module messaging (game-architecture: modules never call each other directly).

export type GameEvents = {
  "shot:strike": { power: number };
  "ball:hit": { speed: number };
  "ball:cushion": { speed: number };
  "ball:pocket": { ball: number; pocket: number };
  "shot:settled": { message: string };
  "turn:changed": { seat: number };
  "game:over": { winnerSeat: number };
};

type Handler<T> = (payload: T) => void;

class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => set.delete(handler as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    this.handlers.get(type)?.forEach((h) => (h as Handler<GameEvents[K]>)(payload));
  }

  clear(): void {
    this.handlers.clear();
  }
}

export const bus = new EventBus();
