import { DEFAULT_PROVIDER, providerIdSchema } from './providers';
import * as z from './zod';

export interface Language {
  // English name; used verbatim in the prompt and as the stored value.
  readonly id: string;
  readonly native: string;
}

export const SAME_LANGUAGE = 'same';

export const SAME_LABEL = 'Same as text';

export const DEFAULT_SETTINGS: Omit<Settings, 'language'> = {
  reasonLanguage: 'English',
  provider: DEFAULT_PROVIDER,
};

export const LANGUAGES: readonly Language[] = [
  { id: 'Afrikaans', native: 'Afrikaans' },
  { id: 'Arabic', native: 'العربية' },
  { id: 'Bengali', native: 'বাংলা' },
  { id: 'Bulgarian', native: 'Български' },
  { id: 'Catalan', native: 'Català' },
  { id: 'Chinese (Simplified)', native: '简体中文' },
  { id: 'Chinese (Traditional)', native: '繁體中文' },
  { id: 'Croatian', native: 'Hrvatski' },
  { id: 'Czech', native: 'Čeština' },
  { id: 'Danish', native: 'Dansk' },
  { id: 'Dutch', native: 'Nederlands' },
  { id: 'English', native: 'English' },
  { id: 'Estonian', native: 'Eesti' },
  { id: 'Finnish', native: 'Suomi' },
  { id: 'French', native: 'Français' },
  { id: 'German', native: 'Deutsch' },
  { id: 'Greek', native: 'Ελληνικά' },
  { id: 'Hebrew', native: 'עברית' },
  { id: 'Hindi', native: 'हिन्दी' },
  { id: 'Hungarian', native: 'Magyar' },
  { id: 'Indonesian', native: 'Bahasa Indonesia' },
  { id: 'Italian', native: 'Italiano' },
  { id: 'Japanese', native: '日本語' },
  { id: 'Korean', native: '한국어' },
  { id: 'Latvian', native: 'Latviešu' },
  { id: 'Lithuanian', native: 'Lietuvių' },
  { id: 'Malay', native: 'Bahasa Melayu' },
  { id: 'Norwegian', native: 'Norsk' },
  { id: 'Persian', native: 'فارسی' },
  { id: 'Polish', native: 'Polski' },
  { id: 'Portuguese', native: 'Português' },
  { id: 'Romanian', native: 'Română' },
  { id: 'Russian', native: 'Русский' },
  { id: 'Serbian', native: 'Српски' },
  { id: 'Slovak', native: 'Slovenčina' },
  { id: 'Slovenian', native: 'Slovenščina' },
  { id: 'Spanish', native: 'Español' },
  { id: 'Swahili', native: 'Kiswahili' },
  { id: 'Swedish', native: 'Svenska' },
  { id: 'Tagalog', native: 'Tagalog' },
  { id: 'Tamil', native: 'தமிழ்' },
  { id: 'Thai', native: 'ไทย' },
  { id: 'Turkish', native: 'Türkçe' },
  { id: 'Ukrainian', native: 'Українська' },
  { id: 'Urdu', native: 'اردو' },
  { id: 'Vietnamese', native: 'Tiếng Việt' },
];

const SEPARATOR = ' — ';

/**
Text shown in the options inputs: "German — Deutsch", or just the name when both are the same.
*/
export function languageLabel(language: Language): string {
  return language.id === language.native
    ? language.id
    : `${language.id}${SEPARATOR}${language.native}`;
}

/**
Maps what the user typed or picked back to a language. Accepts the full label, the English name or the native name, ignoring case and surrounding whitespace.
*/
export function languageFromLabel(text: string): Language | undefined {
  const wanted = text.trim().toLowerCase();
  return wanted === ''
    ? undefined
    : LANGUAGES.find((language) => {
        return (
          languageLabel(language).toLowerCase() === wanted ||
          language.id.toLowerCase() === wanted ||
          language.native.toLowerCase() === wanted
        );
      });
}

const knownLanguageSchema: z.ZodMiniEnum<Record<string, string>> = z.enum(
  LANGUAGES.map((language) => language.id),
);

const languageSchema: z.ZodMiniUnion<[typeof knownLanguageSchema, z.ZodMiniUndefined]> = z.union([
  knownLanguageSchema,
  z.undefined(),
]);

const reasonLanguageSchema: z.ZodMiniUnion<
  [z.ZodMiniLiteral<typeof SAME_LANGUAGE>, typeof knownLanguageSchema]
> = z.union([z.literal(SAME_LANGUAGE), knownLanguageSchema]);

const storedSettingsSchema: z.ZodMiniObject<{
  language: z.ZodMiniCatch<typeof languageSchema>;
  reasonLanguage: z.ZodMiniCatch<typeof reasonLanguageSchema>;
  provider: z.ZodMiniCatch<typeof providerIdSchema>;
}> = z.object({
  // Language id of the text to correct. No default: undefined until the user picks one.
  language: z.catch(languageSchema, undefined),
  // `SAME_LANGUAGE` or a language id.
  reasonLanguage: z.catch(reasonLanguageSchema, DEFAULT_SETTINGS.reasonLanguage),
  // Which API corrects the text.
  provider: z.catch(providerIdSchema, DEFAULT_SETTINGS.provider),
});

/**
Settings as stored.
*/
export type StoredSettings = z.infer<typeof storedSettingsSchema>;

/**
Settings ready for a correction: the text language is chosen.
*/
export type Settings = StoredSettings & { language: string };

const settingsOrDefaultsSchema = z.catch(storedSettingsSchema, storedSettingsSchema.parse({}));

/**
Validates stored values, so arbitrary stored text never reaches the prompt. A text language that is not a known language is undefined: the user must pick one. Other settings fall back to their defaults.
*/
export function normalizeSettings(raw: unknown): StoredSettings {
  return settingsOrDefaultsSchema.parse(raw);
}
