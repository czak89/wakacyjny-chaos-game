export type DepthEntityKind =
  | 'umbrella'
  | 'hut'
  | 'parawan'
  | 'waffle'
  | 'bush'
  | 'inflatable'
  | 'player'
  | 'rescuedKid'
  | 'pineTree';

export interface DepthItem {
  footY: number;
  tieOrder: number;
  kind: DepthEntityKind;
  index: number;
}

/**
 * Zero-GC reusable depth-sorting queue for grounded world entities.
 * Pre-allocates slot objects and performs an in-place insertion sort
 * by footY ascending (north-to-south) with a deterministic tie-breaker
 * so co-planar entities never flicker between frames.
 */
export class DepthQueue {
  private readonly slots: DepthItem[] = [];
  private length = 0;

  constructor(initialCapacity = 128) {
    for (let i = 0; i < initialCapacity; i++) {
      this.slots.push({
        footY: 0,
        tieOrder: 0,
        kind: 'waffle',
        index: 0,
      });
    }
  }

  public clear(): void {
    this.length = 0;
  }

  public get count(): number {
    return this.length;
  }

  public push(footY: number, tieOrder: number, kind: DepthEntityKind, index: number): void {
    if (this.length >= this.slots.length) {
      this.slots.push({ footY, tieOrder, kind, index });
      this.length += 1;
      return;
    }
    const slot = this.slots[this.length];
    slot.footY = footY;
    slot.tieOrder = tieOrder;
    slot.kind = kind;
    slot.index = index;
    this.length += 1;
  }

  public sort(): void {
    const slots = this.slots;
    const n = this.length;
    for (let i = 1; i < n; i++) {
      const current = slots[i];
      const curY = current.footY;
      const curTie = current.tieOrder;
      let j = i - 1;
      while (
        j >= 0 &&
        (slots[j].footY > curY || (slots[j].footY === curY && slots[j].tieOrder > curTie))
      ) {
        slots[j + 1] = slots[j];
        j -= 1;
      }
      slots[j + 1] = current;
    }
  }

  public get(i: number): DepthItem {
    return this.slots[i];
  }
}
