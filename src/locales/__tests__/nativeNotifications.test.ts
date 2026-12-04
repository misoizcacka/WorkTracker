import { describe, expect, it } from '@jest/globals';
import fs from 'fs';
import path from 'path';

/**
 * The notification texts go to the native code (syncNativeStrings), which fills in {{name}} and
 * {{time}} itself. A translation that drops or renames a placeholder shows up as a broken
 * notification only on a phone, so check every language here.
 */

const LOCALES_DIR = path.join(__dirname, '..');
const LANGUAGES = ['en', 'de', 'es', 'fr', 'nl', 'pl', 'sr', 'sv'];

function load(lang: string): Record<string, any> {
  const raw = fs.readFileSync(path.join(LOCALES_DIR, `${lang}.json`), 'utf8');
  return JSON.parse(raw);
}

const placeholders = (text: string) => (text.match(/\{\{\s*\w+\s*\}\}/g) ?? []).map(p => p.replace(/\s/g, '')).sort();

const english = load('en').nativeNotifications as Record<string, string>;

describe('nativeNotifications translations', () => {
  it('has English texts', () => {
    expect(Object.keys(english).length).toBeGreaterThan(0);
  });

  describe.each(LANGUAGES)('%s', lang => {
    const raw = fs.readFileSync(path.join(LOCALES_DIR, `${lang}.json`), 'utf8');
    const texts = (load(lang).nativeNotifications ?? {}) as Record<string, string>;

    it('is UTF-8 without a byte order mark', () => {
      expect(raw.charCodeAt(0)).not.toBe(0xfeff);
      expect(raw).not.toContain('\uFFFD');
    });

    it.each(Object.keys(english))('%s keeps the placeholders', key => {
      expect(typeof texts[key]).toBe('string');
      expect(texts[key].trim()).not.toBe('');
      expect(placeholders(texts[key])).toEqual(placeholders(english[key]));
    });
  });
});
