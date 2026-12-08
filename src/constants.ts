export const MODELS = {
  anthropic: 'claude-haiku-5-5',
  openai: 'gpt-6-luna',
  openrouter: 'anthropic/claude-haiku-5.5',
} as const;
export const MAX_INPUT_CHARS = 8000;
export const REQUEST_TIMEOUT_MS = 60_000;
export const MENU_ID = 'voran';
export const STORAGE_KEYS_API_KEY = {
  anthropic: 'apiKey',
  openai: 'apiKeyOpenai',
  openrouter: 'apiKeyOpenrouter',
} as const;
export const STORAGE_KEY_LANGUAGE = 'language';
export const STORAGE_KEY_REASON_LANGUAGE = 'reasonLanguage';
export const STORAGE_KEY_PROVIDER = 'provider';
