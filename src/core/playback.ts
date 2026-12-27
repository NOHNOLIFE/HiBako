export type FinishReason = 'native' | 'range' | 'failed';
export interface PlaybackRun<Origin> {
  readonly round: number;
  readonly loadId: number;
  readonly by: Origin;
}
interface Terminal<Origin> {
  loadId: number;
  by: Origin;
  paused: boolean;
  seeking: boolean;
  ended: boolean;
  atRangeEnd: boolean;
  failed: boolean;
}

export class PlaybackRuns<Origin> {
  private serial = 0;
  private current: PlaybackRun<Origin> | null = null;
  private active = false;

  request(loadId: number, by: Origin, replay = false): PlaybackRun<Origin> {
    const prev = !replay && this.current;
    if (prev && prev.loadId === loadId && prev.by === by) return prev;
    this.active = false;
    return (this.current = { round: prev ? prev.round : ++this.serial, loadId, by });
  }

  confirm(run: PlaybackRun<Origin>): boolean {
    if (run !== this.current) return false;
    this.active = true;
    return true;
  }

  suspend(run: PlaybackRun<Origin>): void {
    if (run === this.current) this.active = false;
  }

  cancel(run: PlaybackRun<Origin>): void {
    if (run === this.current) this.current = null;
  }

  finish(run: PlaybackRun<Origin>, reason: FinishReason, state: Terminal<Origin>): boolean {
    if (this.current !== run || run.loadId !== state.loadId || run.by !== state.by) return false;
    if (reason === 'failed') {
      if (!state.failed) return false;
    } else {
      if (!this.active || state.seeking || state.failed) return false;
      if (reason === 'native' ? !state.paused || !state.ended : state.paused || !state.atRangeEnd) return false;
    }
    this.current = null;
    return true;
  }
}
