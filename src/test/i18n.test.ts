import { readFileSync, readdirSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { useI18n } from '@/lib/i18n';
import { translationsEn } from '@/lib/translationsEn';
import { translationsBn } from '@/lib/translationsBn';
const translations = Object.fromEntries(Object.keys(translationsEn).map(k => [k, { en: translationsEn[k], bn: translationsBn[k] }]));

/**
 * Guards a silent failure mode: t() substitutes {{name}}, so a string written
 * with single braces renders the literal "{name}" to the customer. Nothing
 * throws, TypeScript cannot see it, and it only shows up if a human happens to
 * look at that exact line — which is how two of these shipped before.
 */
describe('i18n strings', () => {
  const entries = Object.entries(translations) as [string, { bn: string; en: string }][];

  it('has both languages for every key', () => {
    for (const [key, value] of entries) {
      expect(value.bn, `${key}.bn`).toBeTruthy();
      expect(value.en, `${key}.en`).toBeTruthy();
    }
  });

  it('uses {{name}} placeholders, never single braces', () => {
    // Anything in single braces that t() will never substitute.
    const singleBrace = /(?<!\{)\{([a-zA-Z][a-zA-Z0-9_]*)\}(?!\})/;
    const offenders: string[] = [];
    for (const [key, value] of entries) {
      for (const lang of ['bn', 'en'] as const) {
        const match = singleBrace.exec(value[lang]);
        if (match) offenders.push(`${key}.${lang}: {${match[1]}} should be {{${match[1]}}}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('declares the same placeholders in both languages', () => {
    const names = (s: string) => [...s.matchAll(/\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g)].map((m) => m[1]).sort();
    for (const [key, value] of entries) {
      expect(names(value.bn), `${key}: bn/en placeholders differ`).toEqual(names(value.en));
    }
  });

  it('has a text for every key the pages ask for', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/^test\/|^test\\|translations/.test(f));
    const missing = files.flatMap((f) => [...readFileSync(`src/${f}`, 'utf8').matchAll(/\bt\('([a-zA-Z]+\.[\w.]+)'/g)].filter((m) => !(m[1] in translations)).map((m) => `${f}: ${m[1]}`));
    expect(files.length).toBeGreaterThan(100);
    expect(missing).toEqual([]);
  });

  it('actually substitutes the values it is given', () => {
    const t = useI18n.getState().t;
    expect(t('product.viewingNow', { count: 3 })).toContain('3');
    expect(t('product.viewingNow', { count: 3 })).not.toContain('{');
    expect(t('product.viewingNow', { count: '1' })).toBe('1 other person viewing now');
    expect(t('shop.results', { count: 1 })).toBe('1 product');
    expect(t('thanks.title', { name: 'রহিম' })).toContain('রহিম');
    expect(t('thanks.title', { name: 'রহিম' })).not.toContain('{');
  });
});
