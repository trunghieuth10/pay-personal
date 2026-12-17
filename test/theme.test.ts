import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { themes } from '../src/client/theme';

describe('UI themes', () => {
  const styles = readFileSync(resolve(process.cwd(), 'src/client/styles.css'), 'utf8');

  it('includes Cake, VPBank, and MBBank presets in ThemePicker list', () => {
    expect(themes.cake).toBeTruthy();
    expect(themes.vpbank).toBeTruthy();
    expect(themes.mbbank).toBeTruthy();
  });

  it('defines matching CSS custom properties for every non-default theme', () => {
    for (const id of Object.keys(themes)) {
      if (id === 'light') continue;
      const selector = `[data-theme='${id}']`;
      const start = styles.indexOf(selector);
      expect(start, `missing CSS block for ${selector}`).toBeGreaterThan(-1);
      const end = styles.indexOf('}', start);
      const block = styles.slice(start, end);
      expect(block).toContain('--bg-canvas:');
      expect(block).toContain('--rail-bg:');
      expect(block).toContain('--rail-active-pill:');
      expect(block).toContain('--brand:');
    }
  });
});
