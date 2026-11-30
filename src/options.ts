import { attachOptions } from './optionspage';

void attachOptions(document, { storage: chrome.storage.local, permissions: chrome.permissions });
