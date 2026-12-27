/** Seconds as a player shows them: 2:03, or 1:02:03 from an hour on. Pure. */
export function formatMediaTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const pad = (n: number): string => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
