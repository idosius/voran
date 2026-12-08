# 2. How a correction request is built

Date: 2026-12-08. Status: accepted. Files: `src/correction.ts`, `src/claude.ts`, `src/openai.ts`, `src/openrouter.ts`.

## Prompt

- The system prompt is kept short on purpose. A long list of hedges ("leave correct text alone", "return other languages unchanged") made the model wave through garbled words.
- The model first names the mistakes in plain text, then calls the tool. That step, with no separate "text is correct" tool to take as a shortcut, is what made Haiku catch garbled words. The text before the call is ignored. The list-first instruction is exported so the eval can measure the prompt without it.

## Tool choice and thinking

- A forced tool call (`tool_choice: any`/`required`) skips thinking, and without thinking the model catches only the most obvious error per pass (capitalization and agreement slip through). Letting the model choose the tool keeps adaptive thinking on; low effort recovers nearly all fixes at the least delay. The same holds for OpenAI reasoning and OpenRouter.
- The output token limit leaves room for thinking, which counts toward it.
- The retry forces a tool call: no thinking, but it can no longer answer in plain text only. On OpenRouter a forced tool call cannot be combined with Claude's thinking, so the retry turns reasoning off.
- `parallel_tool_calls: false`: one call carries the whole text; a second, parallel call would be ignored.

## Reply classification

A reply is a tool call, plain text without a tool call (worth one retry), output cut off by the token limit, or anything else (refusal, malformed body). A reply that finished normally (not truncated, refused or filtered) without a tool call counts as plain text. A tool call whose arguments cannot be decoded is worth one retry but never means "correct".

## Prompt caching

- Claude: tools and system prompt form a prefix that only changes with the settings. Marking it for caching makes repeat requests (and the retry) read it at a tenth of the price. Below the model's minimum cacheable length the marker is silently ignored.
- OpenAI: the system prompt and tools come first and stay the same per settings, so automatic prompt caching reuses them.
- OpenRouter: the same marker is passed on to Anthropic; other upstream providers cache automatically or ignore it.

## Tool schema strictness

OpenAI and OpenRouter tools are sent with `strict: false`, because strict mode rejects the optional properties and `anyOf` of the segment schema. Without strict mode the model can emit invalid JSON (for example a raw line break in a string), which is handled as a malformed tool call. Tracked as a workaround in #25.

## Reading the reply

- The first `submit_correction` call decides; calls of other tools are ignored. Segments without a correction mean the text was already correct, but only if they really are the input: a model that typed its corrected text into an unchanged piece gets one retry instead of a false "correct". Plain text is never taken as "correct": it may list mistakes.
- Plain text and garbled or mismatched tool arguments are worth one retry. Truncated or refused replies are not: the same request would fail the same way.
- Whitespace and quote style are compared loosely, because a model may re-type them without meaning a correction.
- Each correction is placed on the real input: the model's echo (unchanged pieces plus each correction's `original`) is aligned word by word onto the input, so text the model dropped, added or re-typed cannot shift a correction onto the wrong spot. Unchanged pieces are taken from the input. Both ends of a correction must line up, because with repeated words the alignment can pair its first and last word with different places. An insertion goes after the word before it, or before the word after it at the very start.

## Prompt-injection guards

Text in the selection may tell the model to rewrite it. A spelling or grammar fix adds little text, in no single correction and not spread over many, and adds no bidi controls (which reorder display and could disguise what the dialog shows). So a reply is rejected whole when a correction adds more than a per-correction limit, or all corrections together add more than a fixed count or a share of the input, whichever is more, or when it adds bidi controls. Eval corrections add at most 8 characters each and 19 % of a short input in total; long, badly garbled text may need more. Reasons are cut to a maximum length, so injected text cannot fill the tooltip. The user approves every change.

## Budget

- Text without a single letter (blank, numbers, symbols) has nothing to check, so `fixText` rejects it without calling the API.
- Output is at most about as long as the input, plus room for the per-segment JSON, the reasons, the tool-call wrapper and thinking. Accented words and other scripts can need more than one token per character, so the input length is doubled.
- One deadline covers the whole correction, retry included, so the user never waits much past it.
- Out of credit: OpenRouter answers HTTP 402; OpenAI answers HTTP 429 with code `insufficient_quota`, where unlike a rate limit retrying never helps.
- OpenRouter requests carry app attribution headers.
