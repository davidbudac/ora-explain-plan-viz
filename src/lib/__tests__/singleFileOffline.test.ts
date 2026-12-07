import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { dropRemoteFonts } from '../../../vite.offline';

const root = join(__dirname, '../../..');
const read = (file: string) => readFileSync(join(root, file), 'utf-8');

describe('dropRemoteFonts (single-file build)', () => {
  it('drops the Google Fonts links of index.html and nothing else', () => {
    const html = read('index.html');
    const out = dropRemoteFonts(html);
    expect(out).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(out).toContain('<title>Oracle Plan Visualizer</title>');
    expect(out).toContain('<link rel="manifest"');
    expect(html.length - out.length).toBeLessThan(400);
  });

  it('drops the @import of src/index.css, whose URL has ";" in it, and keeps the CSS after it', () => {
    const css = read('src/index.css');
    const out = dropRemoteFonts(css);
    expect(out).not.toContain('fonts.googleapis.com');
    expect(css.length - out.length).toBeLessThan(300);
    expect(out).toContain('@import "tailwindcss";');
    expect(out).toContain('font-family: Inter, "Segoe UI", sans-serif;');
  });

  it('handles the other @import spellings', () => {
    expect(dropRemoteFonts('@import "https://fonts.googleapis.com/css2?family=A:wght@4;5";\na{b:c}')).toBe('\na{b:c}');
    expect(dropRemoteFonts("@import url(https://example.com/x.css);")).toBe("@import url(https://example.com/x.css);");
  });
});
