import { describe, expect, it } from 'vitest';
import { chooseTrack, extractSubtitleTracks } from '../src/prime/tracks';

const json = {
  audioVideoUrls: { audioTrackMetadata: [{ languageCode: 'en-us', url: 'https://cdn/audio.mp4', displayName: 'English' }] },
  timedTextUrls: {
    result: {
      subtitleUrls: [
        { url: 'https://cdn/en-cc.dfxp', languageCode: 'en-us', displayName: 'English [CC]' },
        { url: 'https://cdn/en.dfxp', languageCode: 'en-us', displayName: 'English' },
        { url: 'https://cdn/es.dfxp', languageCode: 'es-419', displayName: 'Español' },
        { languageCode: 'de-de', displayName: 'no url' },
      ],
      forcedNarrativeUrls: [{ url: 'https://cdn/forced.dfxp', languageCode: 'en-us', displayName: 'English Forced' }],
    },
  },
};

describe('extractSubtitleTracks', () => {
  it('collects subtitle tracks and ignores audio tracks', () => {
    const t = extractSubtitleTracks(json);
    expect(t.map((x) => x.url)).toEqual(['https://cdn/en-cc.dfxp', 'https://cdn/en.dfxp', 'https://cdn/es.dfxp', 'https://cdn/forced.dfxp']);
  });
  it('handles unrelated or empty input', () => {
    expect(extractSubtitleTracks(null)).toEqual([]);
    expect(extractSubtitleTracks({ a: [1, 'x'] })).toEqual([]);
  });
});

describe('chooseTrack', () => {
  const tracks = extractSubtitleTracks(json);
  it('prefers plain subtitles over CC and forced tracks', () => {
    expect(chooseTrack(tracks, ['en'])?.url).toBe('https://cdn/en.dfxp');
  });
  it('falls back to CC when that is all there is', () => {
    expect(chooseTrack(tracks.filter((t) => t.name.includes('CC')), ['en'])?.name).toBe('English [CC]');
  });
  it('follows language preference order', () => {
    expect(chooseTrack(tracks, ['fr', 'es'])?.lang).toBe('es-419');
    expect(chooseTrack(tracks, ['ja'])).toBeNull();
  });
});
