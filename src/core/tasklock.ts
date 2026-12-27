import type { LockHost } from '../types/platform.ts';

export const TASK_LOCK = 'mv-task';
export function guardTask<T>(locks: LockHost | null, task: Promise<T>): Promise<T> {
  void locks?.request(TASK_LOCK, { mode: 'shared' }).then((release) => task.then(release, release));
  return task;
}
