export interface VisitLog {
  since: string;
  last: string;
}
const monday = (day: string): string => {
  const d = new Date(day);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};
export function parseVisit(raw: string | null): VisitLog | null {
  const [since, last] = raw?.split(' ') ?? [];
  return since && last ? { since, last } : null;
}
export function visitOf(log: VisitLog | null, today: string) {
  if (log?.last === today) return null;
  const seen = log && monday(log.last),
    week = seen !== monday(today);
  return {
    since: log?.since ?? monday(today),
    first: !log,
    week,
    month: log?.last.slice(0, 7) !== today.slice(0, 7),
    used: week ? seen : null,
  };
}
