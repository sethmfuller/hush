// CHANGELOG.md's layout, pure. changelog-cli.mjs applies it to the file.

export const UNRELEASED = '## Unreleased';

/**
 * Splits the changelog at its `## ` headings.
 * @param {string} text
 * @returns {{ head: string, sections: { heading: string, body: string }[] }}
 */
export function parseChangelog(text) {
  const parts = text.split(/^(?=## )/m);
  const head = parts[0]?.startsWith('## ') ? '' : (parts.shift() ?? '');
  const sections = parts.map((p) => {
    const nl = p.indexOf('\n');
    return nl < 0 ? { heading: p.trim(), body: '' } : { heading: p.slice(0, nl).trim(), body: p.slice(nl + 1).trim() };
  });
  return { head, sections };
}

/**
 * The version a section heading names, as in `## 1.2.0 – 2026-12-20`, or null.
 * @param {string} heading
 */
export const headingVersion = (heading) => /^## (\d+\.\d+\.\d+\S*) – \d{4}-\d{2}-\d{2}$/.exec(heading)?.[1] ?? null;

/**
 * The notes for one version, or null if the changelog has no section for it.
 * @param {string} text
 * @param {string} version
 */
export function releaseNotes(text, version) {
  const section = parseChangelog(text).sections.find((s) => headingVersion(s.heading) === version);
  return section ? section.body : null;
}

/**
 * Moves what Unreleased lists into a new section for `version`, leaving Unreleased empty.
 * @param {string} text
 * @param {string} version
 * @param {string} date YYYY-MM-DD
 */
export function release(text, version, date) {
  const { head, sections } = parseChangelog(text);
  const unreleased = sections[0];
  if (unreleased?.heading !== UNRELEASED) throw new Error(`CHANGELOG.md must start with "${UNRELEASED}"`);
  if (!unreleased.body) throw new Error('CHANGELOG.md lists nothing under Unreleased: add what changed first');
  if (sections.some((s) => headingVersion(s.heading) === version)) throw new Error(`CHANGELOG.md already has ${version}`);
  const all = [{ heading: UNRELEASED, body: '' }, { heading: `## ${version} – ${date}`, body: unreleased.body }, ...sections.slice(1)];
  return head + all.map((s) => (s.body ? `${s.heading}\n\n${s.body}\n` : `${s.heading}\n`)).join('\n');
}

/**
 * Problems with the changelog's layout, for the test that CI runs.
 * @param {string} text
 * @param {string} version the version in package.json
 * @returns {string[]}
 */
export function changelogProblems(text, version) {
  const { sections } = parseChangelog(text);
  const problems = [];
  if (sections[0]?.heading !== UNRELEASED) problems.push(`the first section must be "${UNRELEASED}"`);
  const versions = [];
  for (const s of sections.slice(1)) {
    const v = headingVersion(s.heading);
    if (!v) problems.push(`"${s.heading}" is not "## x.y.z – YYYY-MM-DD"`);
    else if (!s.body) problems.push(`${v} lists nothing`);
    if (v) versions.push(v);
  }
  if (new Set(versions).size !== versions.length) problems.push('a version appears twice');
  if (!versions.includes(version)) problems.push(`there is no section for ${version}, the version in package.json`);
  return problems;
}
