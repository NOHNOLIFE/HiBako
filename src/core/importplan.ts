import type { Book, FolderBook, ReadingAnchor, ThumbRecord } from '../types/model.ts';
import type { ScanHib } from './scan.ts';
import type { ShapePlan } from './shape.ts';
import type { Affected } from './bookremoval.ts';
import { materializeShape } from './shape.ts';
import { hibWins } from './hib.ts';
import { applyHib, hibPages } from './hibapply.ts';
import { isLoose, isMerged } from './sources.ts';
import { isPackPlaced } from './hibpath.ts';

export interface ImportPlan {
  book: Book;
  pos?: ReadingAnchor | null;
  thumbs: { key: string; value: ThumbRecord }[];
  adopted?: ScanHib;
  announce?: boolean;
  custom?: boolean;
  removed?: Map<string, null>;
  refs?: Affected;
}
export function canReturn(twin: Book, merged: boolean, pack: boolean) {
  return (
    !twin.virtual &&
    !isLoose(twin) &&
    isMerged(twin) === merged &&
    (pack ? twin.sources.every(isPackPlaced) : !twin.sources.every(isPackPlaced) || !!twin.roots?.length)
  );
}
export function planImport(
  shape: ShapePlan,
  rank: number,
  found?: ScanHib,
  twin?: Book,
  rename?: string,
): ImportPlan & { book: FolderBook } {
  const old = shape.previous,
    book = materializeShape(shape),
    hib = found?.hib;
  if (!old && !twin && hib?.id) book.id = hib.id;
  const plan: ImportPlan & { book: FolderBook } = { book, thumbs: [] };
  if (found && hib && (!old || (old.id === hib.id && hibWins(old.updatedAt, hib.updatedAt)))) {
    const had = book.customCover;
    plan.adopted = found;
    plan.announce = !!old && old.updatedAt !== hib.updatedAt;
    plan.pos = applyHib(book, hib, { pageOf: hibPages(book, found, hib), keepCover: !!old });
    plan.custom = !!book.customCover && had !== book.customCover;
    if (!old && hib.updatedAt != null) book.updatedAt = hib.updatedAt;
  }
  if (rename && !book.name && rename !== book.title) book.name = rename;
  book.rank = rank;
  return plan;
}
