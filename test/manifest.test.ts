import { describe, expect, it } from 'vitest';
import manifest from '../public/manifest.json';

describe('manifest permissions', () => {
  it('can inject the text-track script only through activeTab', () => {
    expect(manifest.permissions).toContain('scripting');
    expect(manifest.permissions).toContain('activeTab');
    // scripting with host permissions could reach other tabs; without them it is limited to the
    // tab the user started Hush on. Site access stays with the content scripts' own matches.
    expect(manifest).not.toHaveProperty('host_permissions');
    expect(manifest).not.toHaveProperty('optional_host_permissions');
  });

  it('injects the text-track script instead of declaring it', () => {
    const declared = manifest.content_scripts.flatMap((c) => c.js);
    expect(declared).not.toContain('texttrack-content.js');
  });

  it('asks for nothing beyond what the store listing justifies', () => {
    expect([...manifest.permissions].sort()).toEqual(['activeTab', 'offscreen', 'scripting', 'storage', 'tabCapture']);
  });
});
