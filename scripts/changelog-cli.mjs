// Reads and updates CHANGELOG.md. Run by `npm version` (see package.json) and by the release workflow.
//   node scripts/changelog-cli.mjs check-unreleased   fails if Unreleased lists nothing
//   node scripts/changelog-cli.mjs release            moves Unreleased into a section for package.json's version
//   node scripts/changelog-cli.mjs notes <version>    prints that version's section, for the GitHub release
import { readFileSync, writeFileSync } from 'node:fs';
import { parseChangelog, release, releaseNotes } from './changelog.mjs';

const file = new URL('../CHANGELOG.md', import.meta.url);
const text = readFileSync(file, 'utf8');
const [command, arg] = process.argv.slice(2);
try {
  if (command === 'check-unreleased') {
    if (!parseChangelog(text).sections[0]?.body) throw new Error('CHANGELOG.md lists nothing under Unreleased: add what changed first');
  } else if (command === 'release') {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    writeFileSync(file, release(text, version, new Date().toISOString().slice(0, 10)));
    console.log(`CHANGELOG.md: Unreleased is now ${version}`);
  } else if (command === 'notes' && arg) {
    const notes = releaseNotes(text, arg);
    if (!notes) throw new Error(`CHANGELOG.md has no notes for ${arg}`);
    console.log(notes);
  } else {
    throw new Error('usage: changelog-cli.mjs check-unreleased | release | notes <version>');
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
