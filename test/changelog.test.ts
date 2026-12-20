import { describe, expect, it } from 'vitest';
import { changelogProblems, release, releaseNotes } from '../scripts/changelog.mjs';
import pkg from '../package.json';
import changelog from '../CHANGELOG.md?raw';

const sample = `# Changelog

Intro.

## Unreleased

### Fixed

- A thing.

## 1.0.0 – 2026-01-02

- First.
`;

describe('CHANGELOG.md', () => {
  it('has an Unreleased section and a section for the version in package.json', () => {
    expect(changelogProblems(changelog, pkg.version)).toEqual([]);
  });
});

describe('release', () => {
  it('moves Unreleased into a dated section and leaves Unreleased empty', () => {
    const out = release(sample, '1.1.0', '2026-03-04');
    expect(out).toBe(`# Changelog

Intro.

## Unreleased

## 1.1.0 – 2026-03-04

### Fixed

- A thing.

## 1.0.0 – 2026-01-02

- First.
`);
    expect(changelogProblems(out, '1.1.0')).toEqual([]);
    expect(releaseNotes(out, '1.1.0')).toBe('### Fixed\n\n- A thing.');
  });
  it('refuses when Unreleased is empty or the version is already there', () => {
    const empty = release(sample, '1.1.0', '2026-03-04');
    expect(() => release(empty, '1.2.0', '2026-03-05')).toThrow(/nothing under Unreleased/);
    expect(() => release(sample, '1.0.0', '2026-03-05')).toThrow(/already has 1.0.0/);
  });
});

describe('changelogProblems', () => {
  it('reports a missing version, a bad heading and an empty section', () => {
    expect(changelogProblems(sample, '1.1.0')).toEqual(['there is no section for 1.1.0, the version in package.json']);
    expect(changelogProblems(sample.replace('## Unreleased', '## Next'), '1.0.0')[0]).toMatch(/first section/);
    expect(changelogProblems(sample.replace('1.0.0 – 2026-01-02', '1.0.0'), '1.0.0')[0]).toMatch(/is not/);
    expect(changelogProblems(sample.replace('- First.', ''), '1.0.0')).toEqual(['1.0.0 lists nothing']);
  });
  it('gives no notes for a version it does not have', () => {
    expect(releaseNotes(sample, '9.9.9')).toBeNull();
  });
});
