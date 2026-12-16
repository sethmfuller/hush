import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pageData } from '../src/shared/page-message';

const self = {};
const event = (source: unknown, data: unknown) => ({ source, data }) as MessageEvent<unknown>;

describe('pageData', () => {
  beforeAll(() => {
    (globalThis as { window?: unknown }).window = self;
  });
  afterAll(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('returns messages this window posted with the expected source', () => {
    expect(pageData(event(self, { source: 'hush', type: 'note', text: 'hi' }), 'hush')).toEqual({ source: 'hush', type: 'note', text: 'hi' });
  });
  it('ignores other sources, other windows and data that is not an object', () => {
    expect(pageData(event(self, { source: 'hush-content' }), 'hush')).toBeNull();
    expect(pageData(event({}, { source: 'hush' }), 'hush')).toBeNull();
    expect(pageData(event(self, null), 'hush')).toBeNull();
    expect(pageData(event(self, 'hush'), 'hush')).toBeNull();
  });
});
