# 3. Providers, API keys and host access

Date: 2026-12-08. Status: accepted. Files: `src/providers.ts`, `src/constants.ts`, `src/keycheck.ts`, `src/fixhandler.ts`, `src/openai.ts`, `src/openrouter.ts`, `src/background.ts`.

## Keys

- One stored key per provider. The Anthropic key keeps its original storage name, so keys saved before providers existed survive.
- Key patterns: OpenAI keys are everything starting `sk-` (`sk-proj-`, `sk-svcacct-`, legacy `sk-…`) except Anthropic's and OpenRouter's; OpenRouter keys start `sk-or-v1-`. `keyOwner` names the other provider a key evidently belongs to, so a key is never sent to the wrong vendor after switching providers.
- API keys are printable ASCII. Anything else (zero-width spaces, curly quotes from a copied web page) cannot be sent in a header and would make `fetch` fail like a network error, so the options page rejects it first.
- The fix handler reads provider and key in one storage read, so both always come from the same moment.
- The key check uses a free GET that fails unless the key is valid, and records whether that GET also proves the key may use the model. OpenRouter's model list is public, so its check reads the key's own details instead.

## Host access

OpenRouter's host is in `optional_host_permissions`: a new required host would make Chrome disable Voran on update until the user approves it. Only the API path is requested, not the account pages. On first install the options page opens and asks for the key and, if missing, API access.

## Provider-specific requests and errors

- OpenAI: `store: false`, nothing to continue later, so the text is not kept on OpenAI's side.
- OpenRouter: routing allows only upstream providers that neither store nor train on the text (`data_collection: deny`) and that support tools, tool choice and the other parameters sent (`require_parameters`).
- OpenRouter can answer HTTP 200 with an error, at the top level or on the choice; such replies count as invalid. Its moderation answers HTTP 403 and lists why in `error.metadata.reasons`. "No endpoint" means routing found none that keeps no data and supports every parameter sent, or none the account's privacy or provider settings allow.
- Each adapter can supply a message for error responses the generic wording gets wrong.

## Background messaging

The background listener returns the reply as a promise (Chrome 148, Firefox), or `undefined` for messages without a reply. `@types/chrome` types the listener as returning `void`, so `background.ts` redeclares the event's type to allow the promise. Tracked as a workaround in #26.
