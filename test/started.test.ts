import { describe, expect, it } from 'vitest';
import { StartedMutes } from '../src/muter/started';

const a = { word: 'banana', from: 10, to: 11 };
const b = { word: 'mango', from: 10.5, to: 11.5 };

describe('StartedMutes', () => {
  it('reports every window once as playback passes through', () => {
    const s = new StartedMutes();
    const seen: string[] = [];
    for (let t = 9; t < 13; t += 0.05) seen.push(...s.update([a, b], t).map((w) => w.word));
    expect(seen).toEqual(['banana', 'mango']);
  });
  it('does not repeat a window when a clock correction steps back over its start', () => {
    const s = new StartedMutes();
    expect(s.update([a], 10.01)).toEqual([a]);
    expect(s.update([a], 9.95)).toEqual([]);
    expect(s.update([a], 10.02)).toEqual([]);
  });
  it('reports a window entered midway by seeking, and again on replay', () => {
    const s = new StartedMutes();
    expect(s.update([a], 10.6)).toEqual([a]);
    expect(s.update([a], 2)).toEqual([]);
    expect(s.update([a], 10.1)).toEqual([a]);
  });
});
