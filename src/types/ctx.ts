import type { CoreCtx } from '../core/types.ts';
import type { UiCtx } from '../ui/types.ts';
import type { ReaderCtx } from '../reader/types.ts';
import type { ShelfCtx } from '../shelf/types.ts';
import type { MarksCtx } from '../marks/types.ts';
import type { MediaCtx } from '../media/types.ts';
import type { PanelsCtx } from '../panels/types.ts';
import type { DocCtx } from '../doc/types.ts';
import type { PicCtx } from '../pic/types.ts';

export interface AppCtx {
  started: boolean;
}

export type Ctx = AppCtx & CoreCtx & UiCtx & ReaderCtx & ShelfCtx & MarksCtx & MediaCtx & PanelsCtx & DocCtx & PicCtx;
export type Install = (ctx: Ctx) => void | Promise<void>;
