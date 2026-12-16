export const FLOOR_DB = -60;
export const toDb = (v: number): number => (v <= 0 ? -Infinity : 20 * Math.log10(v));
/** Position of a dB value on a meter that runs from FLOOR_DB to 0. */
export const pct = (db: number): number => Math.max(0, Math.min(100, ((db - FLOOR_DB) / -FLOOR_DB) * 100));
