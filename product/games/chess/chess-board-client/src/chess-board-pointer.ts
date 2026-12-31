import { assert } from '@platform/assert-shared/singleton';
import type { Timers } from '@platform/clock-shared/types';
import { brushFromModifiers } from '@product/chess-board-core-shared/board-shapes';
import type { BoardInteraction } from '@product/chess-board-core-shared/interaction';
import type {
  BoardOrientation,
  Square,
} from '@product/chess-board-core-shared/types';
import type { BoardBox } from '@product/chess-board-shared/board-box';
import {
  createBoardBoxCache,
  squareAt,
  toBoardPoint,
} from '@product/chess-board-shared/board-box';
import type { MotionPolicy } from '@product/chess-board-shared/board-motion';
import { settleDurationMs } from '@product/chess-board-shared/board-motion';
import type { PieceAnimator } from '@product/chess-board-shared/piece-animator';
import type {
  HoverSquare,
  PieceDrag,
} from '@product/chess-board-shared/piece-drag';
import type { PointerSession } from '@product/chess-board-shared/pointer-session';
import { TOUCH_DRAG_THRESHOLD_PX } from '@product/chess-board-shared/pointer-session';
import type { GameCuePort } from '@product/turn-game-client/game-cue-port';
import { type Accessor, flush } from 'solid-js';
import { attemptQuietly } from './attempt-quietly';
import type { UserShapes } from './chess-board-user-shapes';
import type { ReviewInput } from './chess-review-input';

const MARK_HOLD_MS = 450;

export type BoardPointerArgs = {
  readonly timers: Timers;
  readonly review: (
    square: Square,
    event: PointerEvent,
    box: BoardBox
  ) => ReviewInput | undefined;
  readonly boardPx: Accessor<number>;
  readonly orientation: Accessor<BoardOrientation>;
  readonly enableUserArrows: Accessor<boolean>;
  readonly session: PointerSession;
  readonly actions: BoardInteraction;
  readonly userShapes: UserShapes;
  readonly setCursor: (square: Square) => void;
  readonly drag: PieceDrag;
  readonly hover: HoverSquare;
  readonly animator: PieceAnimator;
  readonly motion: Accessor<MotionPolicy>;
  readonly cues: GameCuePort;
  readonly dragActiveClass: string;
  readonly setTouch: (touch: boolean) => void;
};

type Press = {
  readonly pointerId: number;
  readonly button: 'primary' | 'secondary';
  readonly touch: boolean;
  readonly wasSelected: Square | null;
};

type PressListeners = {
  readonly move: (e: PointerEvent) => void;
  readonly up: (e: PointerEvent) => void;
  readonly lost: (e: PointerEvent) => void;
  readonly blur: () => void;
};

function pieceElementAt(host: HTMLElement, square: Square): HTMLElement | null {
  return host.querySelector<HTMLElement>(`[data-piece-square="${square}"]`);
}

function listenPress(host: HTMLElement, listeners: PressListeners): void {
  host.addEventListener('pointermove', listeners.move);
  host.addEventListener('pointerup', listeners.up);
  host.addEventListener('pointercancel', listeners.lost);
  host.addEventListener('lostpointercapture', listeners.lost);
  host.ownerDocument.defaultView?.addEventListener('blur', listeners.blur);
}

function unlistenPress(host: HTMLElement, listeners: PressListeners): void {
  host.removeEventListener('pointermove', listeners.move);
  host.removeEventListener('pointerup', listeners.up);
  host.removeEventListener('pointercancel', listeners.lost);
  host.removeEventListener('lostpointercapture', listeners.lost);
  host.ownerDocument.defaultView?.removeEventListener('blur', listeners.blur);
}

export class BoardPointer {
  private readonly boxes = createBoardBoxCache();
  private host: HTMLElement | null = null;
  private press: Press | null = null;
  private hold: { x: number; y: number; timer: unknown } | null = null;
  private dragCursorActive = false;
  private review: ReviewInput | undefined;
  private listeners: PressListeners | null = null;

  constructor(private readonly args: BoardPointerArgs) {}

  attach(node: HTMLElement): () => void {
    assert.defined(node, 'board pointer attach target must be defined');
    this.host = node;
    node.addEventListener('pointerdown', this.onDown);
    node.addEventListener('contextmenu', this.onContextMenu);
    return () => {
      this.cancelPress();
      node.removeEventListener('pointerdown', this.onDown);
      node.removeEventListener('contextmenu', this.onContextMenu);
      this.host = null;
    };
  }

  cancelPress(): void {
    const press = this.press;
    if (press === null) return;
    const box = this.box();
    this.endPress();
    if (press.button === 'secondary') {
      this.args.userShapes.abort();
      return;
    }
    const moved = this.dragMoved();
    this.args.session.cancel();
    this.releaseDrag(moved, box);
  }

  private dragMoved(): boolean {
    const st = this.args.session.state();
    return st.kind === 'drag' && st.moved;
  }

  private box(): BoardBox {
    if (this.host === null) return { left: 0, top: 0, size: 0 };
    return this.boxes.get(this.host, this.args.boardPx());
  }

  private squareOf(e: PointerEvent): Square | null {
    const b = this.box();
    return squareAt(b, toBoardPoint(b, e), this.args.orientation());
  }

  private readonly onDown = (e: PointerEvent): void => {
    if (this.press !== null) {
      if (e.pointerType === 'touch' && e.pointerId !== this.press.pointerId)
        this.cancelPress();
      return;
    }
    if (this.host === null) return;
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    if (e.button === 2) this.downSecondary(e);
    else this.downPrimary(e);
  };

  private focusSquare(square: Square, touch: boolean): void {
    if (touch || this.host === null) return;
    const button = this.host.querySelector<HTMLElement>(
      `[data-square="${square}"]`
    );
    if (button !== null && button.ownerDocument.activeElement !== button) {
      button.focus({ preventScroll: true });
    }
  }

  private downPrimary(e: PointerEvent): void {
    assert.number(
      e.pointerId,
      'primary pointerdown event must have a finite pointerId'
    );
    const touch = e.pointerType === 'touch';
    this.args.setTouch(touch);
    this.args.userShapes.abort();
    this.startPress(e, {
      pointerId: e.pointerId,
      button: 'primary',
      touch,
      wasSelected: this.args.actions.getSnapshot().selected,
    });
    const square = this.squareOf(e);
    if (square !== null) {
      this.args.setCursor(square);
      flush();
      this.focusSquare(square, touch);
    }
    if (
      square &&
      touch &&
      this.args.enableUserArrows() &&
      !this.args.actions.getSnapshot().pendingPromotion
    ) {
      this.waitForMark(e, square);
    } else this.args.userShapes.clear();
    if (square) this.review = this.args.review(square, e, this.box());
    this.args.session.down(square, e.clientX, e.clientY, e.pointerType);
    if (this.args.session.state().kind === 'drag') {
      this.args.animator.interrupt();
      this.beginDrag(e, touch);
      this.followDrag(e);
    }
  }

  private waitForMark(e: PointerEvent, square: Square): void {
    assert.ok(
      this.press?.pointerId === e.pointerId && this.hold === null,
      'one hold per active pointer'
    );
    const timer = this.args.timers.setTimeout(() => {
      if (this.hold?.timer !== timer || !this.press) return;
      this.hold = null;
      this.args.session.cancel();
      this.releaseDrag(false, this.box());
      this.review = undefined;
      this.press = { ...this.press, button: 'secondary' };
      this.args.actions.cancelAll();
      this.args.userShapes.begin(square, 'primary');
      this.args.cues.feel?.('select');
    }, MARK_HOLD_MS);
    this.hold = { x: e.clientX, y: e.clientY, timer };
  }

  private stopHold(): void {
    if (!this.hold) return;
    assert.ok(this.press?.touch === true, 'only a touch press can own a hold');
    this.args.timers.clearTimeout(this.hold.timer);
    this.hold = null;
  }

  private downSecondary(e: PointerEvent): void {
    if (this.args.actions.getSnapshot().pendingPromotion) return;
    this.args.actions.cancelAll();
    if (!this.args.enableUserArrows()) return;
    const square = this.squareOf(e);
    if (square === null) return;
    const touch = e.pointerType === 'touch';
    this.startPress(e, {
      pointerId: e.pointerId,
      button: 'secondary',
      touch,
      wasSelected: null,
    });
    this.args.userShapes.begin(square, brushFromModifiers(e));
  }

  private startPress(e: PointerEvent, press: Press): void {
    assert.equals(
      press.pointerId,
      e.pointerId,
      'press pointerId must match event pointerId'
    );
    const host = this.host;
    if (host === null) return;
    this.press = press;
    attemptQuietly(() => host.setPointerCapture(e.pointerId));
    const listeners: PressListeners = {
      move: this.onMove,
      up: this.onUp,
      lost: this.onLost,
      blur: this.onBlur,
    };
    listenPress(host, listeners);
    this.listeners = listeners;
  }

  private endPress(): void {
    assert.defined(this.boxes, 'board box cache must exist');
    this.stopHold();
    const pointerId = this.press?.pointerId;
    const listeners = this.listeners;
    if (this.review && this.host) delete this.host.dataset['travel'];
    this.review = undefined;
    this.press = null;
    this.listeners = null;
    this.boxes.clear();
    const host = this.host;
    if (host === null) return;
    if (listeners !== null) unlistenPress(host, listeners);
    if (pointerId !== undefined) {
      attemptQuietly(() => host.releasePointerCapture(pointerId));
    }
  }

  private markDragCursor(press: Press): void {
    assert.number(
      press.pointerId,
      'drag cursor press must have a finite pointerId'
    );
    if (press.touch || this.dragCursorActive || !this.dragMoved()) return;
    this.dragCursorActive = true;
    this.host?.classList.add(this.args.dragActiveClass);
  }

  private readonly onMove = (e: PointerEvent): void => {
    const press = this.press;
    if (press === null || e.pointerId !== press.pointerId) return;
    if (press.button === 'secondary') {
      this.args.userShapes.hover(this.squareOf(e));
      return;
    }
    if ((e.buttons & 2) !== 0) {
      this.cancelPress();
      return;
    }
    if (
      this.hold &&
      Math.hypot(e.clientX - this.hold.x, e.clientY - this.hold.y) >=
        TOUCH_DRAG_THRESHOLD_PX
    ) {
      this.stopHold();
      this.args.userShapes.clear();
    }
    if (this.review && this.host) this.review.preview(this.host, e);
    if (this.args.session.state().kind !== 'drag') return;
    this.args.session.move(e.clientX, e.clientY);
    this.markDragCursor(press);
    this.followDrag(e);
  };

  private readonly onUp = (e: PointerEvent): void => {
    const press = this.press;
    if (press === null || e.pointerId !== press.pointerId) return;
    const box = this.box();
    const square = squareAt(box, toBoardPoint(box, e), this.args.orientation());
    if (this.hold) this.args.userShapes.clear();
    const review = this.review;
    this.endPress();
    if (review?.finish(e)) {
      this.args.session.cancel();
      return;
    }
    if (press.button === 'secondary') {
      this.args.userShapes.end(square);
      return;
    }
    this.finishMove(press, square, box);
  };

  private finishMove(press: Press, square: Square | null, box: BoardBox): void {
    assert.equals(press.button, 'primary', 'only primary presses move pieces');
    const moved = this.dragMoved();
    this.args.session.up(square);
    flush();
    if (
      press.touch &&
      !moved &&
      press.wasSelected !== null &&
      square === press.wasSelected &&
      this.args.actions.getSnapshot().selected === null
    ) {
      this.args.cues.feel?.('deselect');
    }
    this.releaseDrag(moved, box);
  }

  private readonly onLost = (e: PointerEvent): void => {
    if (this.press === null || e.pointerId !== this.press.pointerId) return;
    this.cancelPress();
  };

  private readonly onBlur = (): void => this.cancelPress();

  private readonly onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
    const press = this.press;
    if (press?.button === 'primary' && !press.touch) this.cancelPress();
  };

  private beginDrag(e: PointerEvent, touch: boolean): void {
    const st = this.args.session.state();
    const host = this.host;
    if (st.kind !== 'drag' || host === null) return;
    const el = pieceElementAt(host, st.from);
    if (el === null) return;
    const b = this.box();
    this.args.animator.grab(el);
    this.args.drag.begin({
      element: el,
      clientX: e.clientX,
      clientY: e.clientY,
      cellPx: b.size / 8,
      touch,
    });
    this.args.hover.setTouch(touch);
    if (touch) this.args.cues.feel?.('select');
  }

  private followDrag(e: PointerEvent): void {
    this.args.drag.move(e.clientX, e.clientY);
    const b = this.box();
    const x = e.clientX - b.left;
    const y = e.clientY - b.top;
    if (x < 0 || y < 0 || x >= b.size || y >= b.size) {
      this.args.hover.hide();
      return;
    }
    const cell = b.size / 8;
    assert.positive(cell, 'chess board cell size must be positive');
    this.args.hover.show(Math.floor(x / cell), Math.floor(y / cell));
  }

  private releaseDrag(moved: boolean, box: BoardBox): void {
    assert.nonNegative(box.size, 'board box size must be non-negative');
    if (this.args.drag.element() === null) return;
    const el = this.args.drag.end(box);
    this.args.hover.hide();
    if (this.dragCursorActive) {
      this.dragCursorActive = false;
      this.host?.classList.remove(this.args.dragActiveClass);
    }
    if (el === null) return;
    const policy = this.args.motion();
    this.args.animator.release(el, {
      slide: policy.slides && moved,
      durationMs: settleDurationMs(policy.durationMs),
    });
  }
}
