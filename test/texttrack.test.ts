import { describe, expect, it } from 'vitest';
import { chooseTrack, cuesFromTrack, cueText, trackId, type TrackInfo } from '../src/texttrack/tracks';

const t = (kind: string, language: string, label = '', mode = 'disabled'): TrackInfo => ({ kind, language, label, mode });

describe('chooseTrack', () => {
  it('picks English subtitles or captions', () => {
    expect(chooseTrack([t('subtitles', 'fr'), t('subtitles', 'en-US')])).toBe(1);
    expect(chooseTrack([t('captions', 'en')])).toBe(0);
    expect(chooseTrack([t('subtitles', '', 'English (CC)')])).toBe(0);
  });
  it('ignores other kinds and other languages', () => {
    expect(chooseTrack([t('chapters', 'en'), t('metadata', 'en'), t('descriptions', 'en')])).toBe(-1);
    expect(chooseTrack([t('subtitles', 'de', 'Deutsch'), t('subtitles', 'eng-x')])).toBe(-1);
    expect(chooseTrack([])).toBe(-1);
  });
  it('falls back to a track that names no language', () => {
    expect(chooseTrack([t('subtitles', 'es'), t('subtitles', '')])).toBe(1);
    expect(chooseTrack([t('subtitles', ''), t('subtitles', 'en')])).toBe(1);
  });
  it('prefers the track the viewer is showing, then the first', () => {
    expect(chooseTrack([t('subtitles', 'en'), t('captions', 'en', '', 'showing')])).toBe(1);
    expect(chooseTrack([t('subtitles', 'en'), t('captions', 'en-GB')])).toBe(0);
  });
});

describe('cueText', () => {
  it('removes WebVTT markup and puts lines together', () => {
    expect(cueText('<v Bob>Where were you</v>\n<i>last</i> night?')).toBe('Where were you last night?');
    expect(cueText('Wait <00:00:01.500>for <c.loud>it</c>')).toBe('Wait for it');
  });
  it('decodes entities', () => {
    expect(cueText('Tom &amp; Jerry&nbsp;&lt;3 &#39;yes&#x27;&lrm;')).toBe("Tom & Jerry <3 'yes'");
  });
});

describe('cuesFromTrack', () => {
  it('converts, sorts and drops empty or malformed cues', () => {
    const cues = cuesFromTrack([
      { startTime: 5, endTime: 7, text: 'Second' },
      { startTime: 1, endTime: 3, text: '<i>First</i>' },
      { startTime: 8, endTime: 9, text: '<i> </i>' },
      { startTime: 10, endTime: 10, text: 'Zero length' },
      { startTime: NaN, endTime: 12, text: 'Broken' },
      { startTime: 13, endTime: 14, text: '♪' },
    ]);
    expect(cues).toEqual([
      { begin: 1, end: 3, text: 'First' },
      { begin: 5, end: 7, text: 'Second' },
    ]);
  });
});

describe('trackId', () => {
  it('names a track by its place, language and label', () => {
    expect(trackId(2, t('subtitles', 'en', 'English'))).toBe('track:2:en:English');
  });
});
