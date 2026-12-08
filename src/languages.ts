import { DEFAULT_PROVIDER, providerIdSchema } from './providers';
import * as z from './zod';

export interface Language {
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
  { id: 'Catalan', native: 'Català' },
  { id: 'Croatian', native: 'Hrvatski' },
  { id: 'Czech', native: 'Čeština' },
  { id: 'Danish', native: 'Dansk' },
  { id: 'Dutch', native: 'Nederlands' },
  { id: 'English', native: 'English' },
  { id: 'Estonian', native: 'Eesti' },
  { id: 'Finnish', native: 'Suomi' },
  { id: 'French', native: 'Français' },
  { id: 'German', native: 'Deutsch' },
  { id: 'Hungarian', native: 'Magyar' },
  { id: 'Indonesian', native: 'Bahasa Indonesia' },
  { id: 'Italian', native: 'Italiano' },
  { id: 'Latvian', native: 'Latviešu' },
  { id: 'Lithuanian', native: 'Lietuvių' },
  { id: 'Malay', native: 'Bahasa Melayu' },
  { id: 'Norwegian', native: 'Norsk' },
  { id: 'Polish', native: 'Polski' },
  { id: 'Portuguese', native: 'Português' },
  { id: 'Romanian', native: 'Română' },
  { id: 'Slovak', native: 'Slovenčina' },
  { id: 'Slovenian', native: 'Slovenščina' },
  { id: 'Spanish', native: 'Español' },
  { id: 'Swahili', native: 'Kiswahili' },
  { id: 'Swedish', native: 'Svenska' },
  { id: 'Tagalog', native: 'Tagalog' },
  { id: 'Turkish', native: 'Türkçe' },
  { id: 'Vietnamese', native: 'Tiếng Việt' },
];

const SEPARATOR = ' — ';

export function languageLabel(language: Language): string {
  return language.id === language.native
    ? language.id
    : `${language.id}${SEPARATOR}${language.native}`;
}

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
  language: z.catch(languageSchema, undefined),
  reasonLanguage: z.catch(reasonLanguageSchema, DEFAULT_SETTINGS.reasonLanguage),
  provider: z.catch(providerIdSchema, DEFAULT_SETTINGS.provider),
});

export type StoredSettings = z.infer<typeof storedSettingsSchema>;

export type Settings = StoredSettings & { language: string };

const settingsOrDefaultsSchema = z.catch(storedSettingsSchema, storedSettingsSchema.parse({}));

export function normalizeSettings(raw: unknown): StoredSettings {
  return settingsOrDefaultsSchema.parse(raw);
}
