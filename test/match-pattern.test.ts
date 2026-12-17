import { describe, expect, it } from 'vitest';
import { matchesPattern } from '../src/shared/match-pattern';
import manifest from '../public/manifest.json';

describe('matchesPattern', () => {
  it('matches the host, with or without subdomains', () => {
    expect(matchesPattern('https://*.example.com/*', 'https://www.example.com/a')).toBe(true);
    expect(matchesPattern('https://*.example.com/*', 'https://example.com/')).toBe(true);
    expect(matchesPattern('https://*.example.com/*', 'https://badexample.com/')).toBe(false);
    expect(matchesPattern('https://www.example.com/*', 'https://shop.example.com/')).toBe(false);
  });
  it('checks the scheme', () => {
    expect(matchesPattern('https://www.example.com/*', 'http://www.example.com/')).toBe(false);
  });
  it('matches the path, with * for any characters', () => {
    expect(matchesPattern('https://www.example.com/gp/video/*', 'https://www.example.com/gp/video/detail/X1')).toBe(true);
    expect(matchesPattern('https://www.example.com/gp/video/*', 'https://www.example.com/gp/cart/view.html')).toBe(false);
    expect(matchesPattern('https://www.example.com/*/dp/*', 'https://www.example.com/Some-Title/dp/X1?ref=a')).toBe(true);
    expect(matchesPattern('https://www.example.com/*/dp/*', 'https://www.example.com/dp/X1')).toBe(false);
  });
  it('rejects addresses that do not parse', () => {
    expect(matchesPattern('https://www.example.com/*', 'not a url')).toBe(false);
  });
});

describe('Prime Video content scripts', () => {
  const amazon = (url: string) => manifest.content_scripts.some((c) => c.matches.some((m) => matchesPattern(m, url)));
  it('run on Prime Video pages on Amazon', () => {
    expect(amazon('https://www.amazon.com/gp/video/detail/B000000000/ref=x')).toBe(true);
    expect(amazon('https://www.amazon.co.uk/dp/B000000000')).toBe(true);
    expect(amazon('https://www.amazon.de/Some-Title/dp/B000000000')).toBe(true);
    expect(amazon('https://www.primevideo.com/detail/0ABC')).toBe(true);
  });
  it('stay off shopping and account pages', () => {
    expect(amazon('https://www.amazon.com/')).toBe(false);
    expect(amazon('https://www.amazon.com/gp/cart/view.html')).toBe(false);
    expect(amazon('https://www.amazon.com/gp/your-account/order-history')).toBe(false);
    expect(amazon('https://www.amazon.com/ap/signin')).toBe(false);
    expect(amazon('https://www.amazon.com/s?k=kettle')).toBe(false);
  });
});
