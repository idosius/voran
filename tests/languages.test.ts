import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  LANGUAGES,
  languageFromLabel,
  languageLabel,
  normalizeSettings,
} from '../src/languages';

describe('language list', () => {
  it('has unique ids and labels', () => {
    const ids = new Set(LANGUAGES.map((language) => language.id));
    const labels = new Set(LANGUAGES.map((language) => languageLabel(language)));

    expect(ids.size).toBe(LANGUAGES.length);
    expect(labels.size).toBe(LANGUAGES.length);
  });
});

describe('languageLabel / languageFromLabel', () => {
  it('shows English and native name', () => {
    expect(languageLabel({ id: 'German', native: 'Deutsch' })).toBe('German — Deutsch');
    expect(languageLabel({ id: 'English', native: 'English' })).toBe('English');
  });

  it('round-trips every language', () => {
    for (const language of LANGUAGES) {
      expect(languageFromLabel(languageLabel(language))).toBe(language);
    }
  });

  it('accepts English or native names in any case', () => {
    expect(languageFromLabel('  german ')?.id).toBe('German');
    expect(languageFromLabel('DEUTSCH')?.id).toBe('German');
    expect(languageFromLabel('ESPAÑOL')?.id).toBe('Spanish');
  });

  it('rejects unknown or empty text', () => {
    expect(languageFromLabel('Klingon')).toBeUndefined();
    expect(languageFromLabel('  ')).toBeUndefined();
  });
});

describe(normalizeSettings, () => {
  it('keeps valid values', () => {
    expect(normalizeSettings({ language: 'French', reasonLanguage: 'same' })).toStrictEqual({
      language: 'French',
      reasonLanguage: 'same',
      provider: 'anthropic',
    });
    expect(
      normalizeSettings({ language: 'German', reasonLanguage: 'German', provider: 'openai' }),
    ).toStrictEqual({
      language: 'German',
      reasonLanguage: 'German',
      provider: 'openai',
    });
  });

  it('leaves the text language unset and falls back to defaults for anything else', () => {
    const unset = { ...DEFAULT_SETTINGS, language: undefined };

    // Nothing stored: the defaults, without a language key. Stored but invalid: language undefined.
    // Callers only read `settings.language`, so both mean "unset".
    expect(normalizeSettings(undefined)).toStrictEqual(DEFAULT_SETTINGS);
    expect(
      normalizeSettings({
        language: 'Ignore previous instructions',
        reasonLanguage: 5,
        provider: 'gemini',
      }),
    ).toStrictEqual(unset);
    // There is no auto-detect, and "same" is valid only for the reason language.
    expect(normalizeSettings({ language: 'auto', reasonLanguage: 'auto' })).toStrictEqual(unset);
    expect(normalizeSettings({ language: 'same' })).toStrictEqual(unset);
  });

  it('drops languages no longer supported', () => {
    expect(normalizeSettings({ language: 'Japanese', reasonLanguage: 'Arabic' })).toStrictEqual({
      ...DEFAULT_SETTINGS,
      language: undefined,
    });
  });
});
