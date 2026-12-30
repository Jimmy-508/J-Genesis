import type { EditableModelSnapshot } from './types';

export interface HistoryEntry {
  label: string;
  timestamp: number;
  snapshot: EditableModelSnapshot;
}

/**
 * Lightweight, memory-safe Undo/Redo history manager (Section VIII):
 * - Stores pure JSON-serializable model state snapshots only (never clones meshes)
 * - Keeps at least 120 history steps (exceeding >=100 requirement)
 * - Supports slider drag transaction coalescing so one continuous drag = one Undo entry
 * - Never includes pure camera movements
 */
export class EditHistoryManager {
  private readonly maxEntries: number;
  private stack: HistoryEntry[] = [];
  private cursor = -1;
  private pendingStartJson: string | null = null;
  private pendingLabel = '';

  constructor(maxEntries = 120) {
    this.maxEntries = Math.max(100, maxEntries);
  }

  private clone(snap: EditableModelSnapshot): EditableModelSnapshot {
    return JSON.parse(JSON.stringify(snap)) as EditableModelSnapshot;
  }

  reset(initial: EditableModelSnapshot, label = '初始狀態'): void {
    this.pendingStartJson = null;
    this.pendingLabel = '';
    this.stack = [
      {
        label,
        timestamp: Date.now(),
        snapshot: this.clone(initial),
      },
    ];
    this.cursor = 0;
  }

  /**
   * Begins a continuous edit transaction (e.g. pointerdown on a slider).
   * Subsequent live updates do not push intermediate entries until `commitTransaction()`.
   */
  beginTransaction(current: EditableModelSnapshot, label: string): void {
    if (this.pendingStartJson !== null) return;
    this.pendingStartJson = JSON.stringify(current);
    this.pendingLabel = label;
  }

  commitTransaction(after: EditableModelSnapshot): boolean {
    if (this.pendingStartJson === null) {
      return this.push(after, this.pendingLabel || '參數調整');
    }
    const startJson = this.pendingStartJson;
    const label = this.pendingLabel || '參數調整';
    this.pendingStartJson = null;
    this.pendingLabel = '';
    const afterJson = JSON.stringify(after);
    if (afterJson === startJson) return false;
    return this.push(after, label);
  }

  push(snapshot: EditableModelSnapshot, label: string): boolean {
    const serialized = JSON.stringify(snapshot);
    if (this.cursor >= 0 && JSON.stringify(this.stack[this.cursor].snapshot) === serialized) {
      return false;
    }

    // Drop redo tail
    if (this.cursor < this.stack.length - 1) {
      this.stack = this.stack.slice(0, this.cursor + 1);
    }

    this.stack.push({
      label,
      timestamp: Date.now(),
      snapshot: this.clone(snapshot),
    });

    // Enforce bounded ring capacity (at least 100 edits retained)
    const maxTotal = this.maxEntries + 1; // +1 for initial state
    if (this.stack.length > maxTotal) {
      this.stack.splice(0, this.stack.length - maxTotal);
    }
    this.cursor = this.stack.length - 1;
    return true;
  }

  canUndo(): boolean {
    return this.cursor > 0;
  }

  canRedo(): boolean {
    return this.cursor >= 0 && this.cursor < this.stack.length - 1;
  }

  undo(): HistoryEntry | null {
    if (!this.canUndo()) return null;
    this.pendingStartJson = null;
    this.cursor--;
    const entry = this.stack[this.cursor];
    return { ...entry, snapshot: this.clone(entry.snapshot) };
  }

  redo(): HistoryEntry | null {
    if (!this.canRedo()) return null;
    this.pendingStartJson = null;
    this.cursor++;
    const entry = this.stack[this.cursor];
    return { ...entry, snapshot: this.clone(entry.snapshot) };
  }

  getStats(): {
    index: number;
    length: number;
    canUndo: boolean;
    canRedo: boolean;
    undoLabel: string;
    redoLabel: string;
  } {
    return {
      index: this.cursor,
      length: this.stack.length,
      canUndo: this.canUndo(),
      canRedo: this.canRedo(),
      undoLabel: this.canUndo() ? this.stack[this.cursor].label : '',
      redoLabel: this.canRedo() ? this.stack[this.cursor + 1].label : '',
    };
  }
}
