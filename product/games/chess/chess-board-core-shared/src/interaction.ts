import { assert } from '@platform/assert-shared/singleton';
import type { BoardRulesPort } from './board-rules';
import type { TryMoveOk } from './game';
import { indexFromSquare } from './geometry';
import type { PremoveQueue, QueuedPremove } from './premove-queue';
import { createPremoveQueue } from './premove-queue';
import type { Move, PieceColor, Square } from './types';

type PendingPromotion = {
  readonly from: Square;
  readonly to: Square;
  readonly color: PieceColor;
};

type InteractionState = {
  readonly interactive: boolean;
  readonly selected: Square | null;
  readonly dragFrom: Square | null;
  readonly pendingPromotion: PendingPromotion | null;
};

export type BoardInteractionSnapshot = InteractionState & {
  readonly premove: QueuedPremove | null;
  readonly premoves: readonly QueuedPremove[];
  readonly legalTargets: readonly Square[];
};

export type DropOutcome =
  | { readonly kind: 'promotion'; readonly pending: PendingPromotion }
  | { readonly kind: 'illegal' }
  | { readonly kind: 'ignored' }
  | { readonly kind: 'applied'; readonly result: TryMoveOk }
  | { readonly kind: 'premove'; readonly premove: QueuedPremove };

export type BoardInteractionHooks = {
  readonly onApplied?: (
    result: TryMoveOk,
    origin: 'manual' | 'premove'
  ) => void;
  readonly onIllegal?: (from: Square, to: Square) => void;
  readonly onSelect?: (square: Square) => void;
  readonly onPromotionCancel?: () => void;
};

const EMPTY_TARGETS: readonly Square[] = Object.freeze([]);

export class BoardInteraction {
  private snapshot: BoardInteractionSnapshot;
  private readonly listeners = new Set<() => void>();
  private premovesEnabled = false;
  private autoPromoteQueen = false;
  private playerColor: PieceColor | null = null;
  private readonly premoveQueue: PremoveQueue;

  constructor(
    private readonly rules: BoardRulesPort,
    private readonly hooks: BoardInteractionHooks = {},
    interactive = true,
    premoveMax = 5
  ) {
    assert.nonNegativeInteger(
      premoveMax,
      'BoardInteraction: premoveMax must be a non-negative integer'
    );
    this.premoveQueue = createPremoveQueue(premoveMax);
    this.snapshot = {
      interactive,
      selected: null,
      dragFrom: null,
      pendingPromotion: null,
      premove: null,
      premoves: this.premoveQueue.list(),
      legalTargets: EMPTY_TARGETS,
    };
  }

  getSnapshot = (): BoardInteractionSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  setPremovesEnabled(enabled: boolean): void {
    assert.boolean(
      enabled,
      'BoardInteraction: premovesEnabled must be a boolean'
    );
    if (this.premovesEnabled === enabled) return;
    this.premovesEnabled = enabled;
    if (enabled) return;

    const { selected, premove } = this.snapshot;
    const clearSelection = selected !== null && !this.ownsPiece(selected);
    if (!clearSelection && premove === null) return;

    this.premoveQueue.clear();
    this.publish({ selected: clearSelection ? null : selected });
  }

  setPremoveMax(max: number): void {
    this.premoveQueue.setMax(max);
    if (this.premoveQueue.list() !== this.snapshot.premoves) this.publish();
  }

  setPlayerColor(color: PieceColor | null): void {
    assert.ok(
      color === null || color === 'w' || color === 'b',
      'BoardInteraction: playerColor must be w, b, or null'
    );
    if (this.playerColor !== color && this.premoveCtl.current() !== null)
      this.cancelAll();
    this.playerColor = color;
  }

  setAutoPromoteQueen(enabled: boolean): void {
    assert.boolean(
      enabled,
      'BoardInteraction: autoPromoteQueen must be a boolean'
    );
    this.autoPromoteQueen = enabled;
  }

  private publish(patch: Partial<InteractionState> = {}): void {
    assert.record(patch, 'BoardInteraction: snapshot patch must be an object');
    const premoves = this.premoveQueue.list();
    const next = {
      ...this.snapshot,
      ...patch,
      premoves,
      premove: premoves[0] ?? null,
    };
    const origin = next.selected ?? next.dragFrom;
    next.legalTargets =
      origin === null ? EMPTY_TARGETS : this.targetsFrom(origin);
    this.snapshot = next;
    for (const listener of [...this.listeners]) listener();
  }

  private targetsFrom(origin: Square): readonly Square[] {
    if (this.ownsPiece(origin)) return this.rules.legalTargetsFrom(origin);
    if (this.isPremovable(origin)) {
      return this.rules.premoveTargetsFrom(origin);
    }
    return EMPTY_TARGETS;
  }

  private ownsPiece(square: Square): boolean {
    return this.rules.ownsMovable(square);
  }

  private isPremovable(square: Square): boolean {
    return this.rules.isPremovable(
      square,
      this.playerColor,
      this.premovesEnabled
    );
  }

  setInteractive(interactive: boolean): void {
    if (interactive === this.snapshot.interactive) return;
    if (interactive) {
      this.publish({ interactive });
      return;
    }
    this.premoveQueue.clear();
    this.publish({
      interactive,
      selected: null,
      dragFrom: null,
      pendingPromotion: null,
    });
  }

  clear(opts?: { readonly retainPremove?: boolean }): void {
    if (opts?.retainPremove !== true) this.premoveQueue.clear();
    this.publish({
      selected: null,
      dragFrom: null,
      pendingPromotion: null,
    });
  }

  cancelAll(): void {
    const s = this.snapshot;
    const hadPromotion = s.pendingPromotion !== null;
    const idle =
      s.selected === null &&
      s.dragFrom === null &&
      !hadPromotion &&
      s.premoves.length === 0;
    if (idle) return;
    this.premoveQueue.clear();
    this.publish({
      selected: null,
      dragFrom: null,
      pendingPromotion: null,
    });
    if (hadPromotion) this.hooks.onPromotionCancel?.();
  }

  private acceptsGestures(): boolean {
    return this.snapshot.interactive && this.snapshot.pendingPromotion === null;
  }

  tap(square: Square): void {
    if (!this.acceptsGestures()) return;
    const { selected, premove } = this.snapshot;
    if (selected === null) {
      this.tapWithoutSelection(square, premove);
      return;
    }
    this.tapWithSelection(selected, square);
  }

  private tapWithoutSelection(
    square: Square,
    premove: QueuedPremove | null
  ): void {
    const selectable = this.ownsPiece(square) || this.isPremovable(square);
    if (premove !== null && !selectable) {
      this.premoveQueue.clear();
      this.publish();
      return;
    }
    if (selectable) this.select(square);
  }

  private tapWithSelection(selected: Square, square: Square): void {
    if (square === selected) {
      this.publish({ selected: null });
      return;
    }
    if (this.reselects(square)) {
      this.select(square);
      return;
    }
    this.publish({ selected: null });
    this.drop(selected, square);
  }

  private select(square: Square): void {
    this.publish({ selected: square });
    this.hooks.onSelect?.(square);
  }

  private reselects(square: Square): boolean {
    if (this.snapshot.legalTargets.includes(square)) return false;
    return this.ownsPiece(square) || this.isPremovable(square);
  }

  canDrag(square: Square): boolean {
    if (!this.acceptsGestures()) return false;
    return this.ownsPiece(square) || this.isPremovable(square);
  }

  beginDrag(square: Square): boolean {
    if (!this.canDrag(square)) return false;
    this.publish({ dragFrom: square, selected: null });
    return true;
  }

  cancelDrag(): void {
    if (this.snapshot.dragFrom === null) return;
    this.publish({ dragFrom: null });
  }

  private queuePremove(premove: QueuedPremove): DropOutcome {
    const queued = this.premoveQueue.enqueue(premove);
    const { dragFrom, selected } = this.snapshot;
    if (queued || dragFrom !== null || selected !== null) {
      this.publish({ dragFrom: null, selected: null });
    }
    return queued ? { kind: 'premove', premove } : { kind: 'ignored' };
  }

  drop(from: Square, to: Square): DropOutcome {
    if (!this.acceptsGestures()) return { kind: 'ignored' };
    if (this.isPremovable(from) && !this.ownsPiece(from)) {
      return this.queuePremove({ from, to });
    }
    return this.play({ from, to }, 'manual');
  }

  private play(move: Move, origin: 'manual' | 'premove'): DropOutcome {
    const { from, to } = move;
    if (
      move.promotion === undefined &&
      this.rules.moveRequiresPromotion(from, to)
    ) {
      if (this.autoPromoteQueen) {
        return this.applyMove({ from, to, promotion: 'q' }, origin);
      }
      const position = this.rules.getPosition();
      const pending: PendingPromotion = {
        from,
        to,
        color: position[indexFromSquare(from)]?.color ?? this.rules.getTurn(),
      };
      this.publish({ dragFrom: null, pendingPromotion: pending });
      return { kind: 'promotion', pending };
    }
    return this.applyMove(move, origin);
  }

  private applyMove(move: Move, origin: 'manual' | 'premove'): DropOutcome {
    const result = this.rules.tryMove(move);
    if (!result.ok) {
      this.publish({ dragFrom: null });
      this.hooks.onIllegal?.(move.from, move.to);
      return { kind: 'illegal' };
    }
    this.publish({
      dragFrom: null,
      pendingPromotion: null,
    });
    this.hooks.onApplied?.(result, origin);
    return { kind: 'applied', result };
  }

  flushPremove(): DropOutcome | null {
    if (this.snapshot.premove === null || !this.acceptsGestures()) return null;
    if (this.rules.getTurn() !== this.playerColor) return null;
    const queued = this.premoveQueue.shift();
    if (queued === null) return null;
<<<<<<< HEAD
    this.publish();
    if (!this.ownsPiece(queued.from)) return null;
    if (queued.promotion !== undefined) {
      return this.applyMove({
        from: queued.from,
        to: queued.to,
        promotion: queued.promotion,
      });
    }
    return this.drop(queued.from, queued.to);
||||||| parent of 5442bc49a1 (Enable live chess premoves, accessible marks and synced board and sound controls)
    if (!this.ownsPiece(queued.from)) return null;
    if (queued.promotion !== undefined) {
      return this.applyMove({
        from: queued.from,
        to: queued.to,
        promotion: queued.promotion,
      });
    }
    return this.drop(queued.from, queued.to);
=======
    const outcome = this.ownsPiece(queued.from)
      ? this.play(queued, 'premove')
      : null;
    if (outcome === null || outcome.kind === 'illegal') this.cancelAll();
    return outcome;
>>>>>>> 5442bc49a1 (Enable live chess premoves, accessible marks and synced board and sound controls)
  }

  pickPromotion(promotion: NonNullable<Move['promotion']>): boolean {
    const pending = this.snapshot.pendingPromotion;
    if (pending === null) return false;
    this.publish({ pendingPromotion: null });
    const result = this.rules.tryMove({
      from: pending.from,
      to: pending.to,
      promotion,
    });
    if (!result.ok) {
      this.hooks.onIllegal?.(pending.from, pending.to);
      return false;
    }
    this.hooks.onApplied?.(result, 'manual');
    return true;
  }

  cancelPromotion(): void {
    if (this.snapshot.pendingPromotion === null) return;
    this.publish({ pendingPromotion: null });
    this.hooks.onPromotionCancel?.();
  }
}
