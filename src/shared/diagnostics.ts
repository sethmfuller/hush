import type { Snapshot } from './messages';
import type { Settings } from './settings';

export interface DiagnosticsInfo {
  version: string;
  userAgent: string;
  /** Host name of the tab the popup is open on. The full address is left out, since it can say what is being watched. */
  pageHost: string | null;
  running: 'no' | 'this tab' | 'another tab';
  startError: string | null;
  snapshot: Snapshot | null;
  settings: Settings;
  /** The built-in word list, to count the user's changes to it. */
  defaultWords: string[];
}

/**
 * A plain-text report for the user to paste into a bug report. It counts words but never lists
 * them: the lists can hold slurs or spoilers, and the user may not want to share them.
 */
export function formatDiagnostics(d: DiagnosticsInfo): string {
  const s = d.settings;
  const builtIn = new Set(d.defaultWords);
  const mine = new Set(s.words);
  const added = s.words.filter((w) => !builtIn.has(w)).length;
  const removed = d.defaultWords.filter((w) => !mine.has(w)).length;
  const snap = d.snapshot;
  const lines = [
    'Hush diagnostics',
    `Version: ${d.version}`,
    `Browser: ${d.userAgent}`,
    `Page: ${d.pageHost ?? 'unknown'}`,
    `Running: ${d.running}`,
  ];
  if (d.startError) lines.push(`Start error: ${d.startError}`);
  if (snap) {
    lines.push(`Status: ${snap.status}`);
    if (snap.problem) lines.push(`Problem: ${snap.problem}`);
    if (snap.subs) lines.push(`Mode: ${snap.subs.mode}, delay ${snap.subs.delaySec} s. ${snap.subs.text}`);
    lines.push(`Muted so far: ${snap.muteCount}`);
    const live = snap.live;
    if (live.words > 0) lines.push(`Live mode: ${live.words} blocked ${live.words === 1 ? 'word' : 'words'} heard, ${live.late} muted late, ${live.missed} too late to mute`);
  }
  lines.push(
    `Blocked words: ${s.words.length} (${added} added, ${removed} built-in removed)`,
    `Spoilers: ${s.spoilersOn ? 'on' : 'off'}, ${s.spoilerWords.length} listed`,
    `Muted words: ${s.bleep ? 'bleep' : 'silence'}`,
    `Timing: delay ${s.delaySec} s, padding ${s.padSec} s, subtitle margin ${s.subMarginSec} s`,
  );
  if (snap && snap.marks.length > 0) {
    lines.push('', 'Marked in the popup:', ...[...snap.marks].sort((a, b) => a.at - b.at).map((m) => `+${((m.at - snap.startedAt) / 1000).toFixed(1)}s ${m.text}`));
  }
  if (snap && snap.log.length > 0) lines.push('', 'Recent events:', ...snap.log);
  return lines.join('\n');
}
