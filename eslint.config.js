import comments from '@eslint-community/eslint-plugin-eslint-comments';
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jestDom from 'eslint-plugin-jest-dom';
import testingLibrary from 'eslint-plugin-testing-library';
import unicorn from 'eslint-plugin-unicorn';
import vitest from '@vitest/eslint-plugin';
import voranRules from './eslint-rules/no-comments.js';
import tseslint from 'typescript-eslint';

const COMMENTS = '@eslint-community/eslint-comments';

const SCHEMAS = 'Reuse the schemas in messages.ts, providers.ts and languages.ts where they fit.';

// Import the src/zod.ts module as a namespace: it turns on jitless mode (no eval probe under the
// extension CSP), and only the namespace form lets esbuild drop unused Zod code such as the
// locales; `import { z }` keeps all of Zod.
const ZOD_NAMESPACE_IMPORT = {
  selector:
    'ImportDeclaration[source.value=/^[.].*zod$/] > :matches(ImportSpecifier, ImportDefaultSpecifier)',
  message: "Import Zod as a namespace: `import * as z from './zod'`.",
};

// Data from storage, messages and API replies is validated with Zod schemas, not hand-written guards.
const ZOD_VALIDATION = [
  {
    // Feature detection (`typeof x === 'function'`) stays allowed.
    selector: "BinaryExpression[right.value!='function'] > UnaryExpression.left[operator='typeof']",
    message: `Validate unknown data with a Zod schema (safeParse/.catch), not typeof. ${SCHEMAS}`,
  },
  {
    selector: "CallExpression[callee.object.name='Array'][callee.property.name='isArray']",
    message: `Validate unknown data with a Zod schema (z.array), not Array.isArray. ${SCHEMAS}`,
  },
  {
    selector:
      ":function[returnType.typeAnnotation.type='TSTypePredicate'] > Identifier.params[typeAnnotation.typeAnnotation.type='TSUnknownKeyword']",
    message: `Replace the type guard on unknown with a Zod schema. ${SCHEMAS}`,
  },
  {
    // In Zod 4 a missing key fails z.unknown()/z.any() unless it is wrapped in z.optional().
    selector:
      "Property > CallExpression.value[callee.object.name='z'][callee.property.name=/^(unknown|any)$/]",
    message: 'Wrap in z.optional(): Zod 4 rejects a missing key typed z.unknown() or z.any().',
  },
];

export default tseslint.config(
  // The eval/ directory holds a Node script that runs the model eval against the real API, and
  // .claude/ holds the browser verification script: neither is extension code.
  {
    ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'eval/*.mjs', '.claude/**', '.cache/**'],
  },
  { linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' } },
  js.configs.all,
  tseslint.configs.all,
  unicorn.configs.all,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['*.mjs', '*.js', '.*.js', 'vitest.config.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Build DOM with createElement/textContent.' },
        { property: 'outerHTML', message: 'Build DOM with createElement/textContent.' },
        { property: 'insertAdjacentHTML', message: 'Build DOM with createElement/textContent.' },
      ],
      'no-restricted-syntax': ['error', ZOD_NAMESPACE_IMPORT],
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          // Covers 'zod', 'zod/mini' and every other entry point.
          patterns: [
            {
              regex: '^zod(/|$)',
              message:
                "Import `* as z` from src/zod.ts: Zod Mini with Zod's eval probe turned off (blocked by the extension CSP).",
            },
          ],
        },
      ],
      '@typescript-eslint/switch-exhaustiveness-check': [
        'error',
        { requireDefaultForNonUnion: true },
      ],

      // Options that make a rule agree with the other rules and the code style.
      'one-var': ['error', 'never'],
      'capitalized-comments': ['error', 'always', { ignoreConsecutiveComments: true }],
      'func-style': ['error', 'declaration'],
      'sort-imports': ['error', { ignoreDeclarationSort: true }],
      'no-void': ['error', { allowAsStatement: true }],
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'default', format: ['camelCase'], leadingUnderscore: 'allow' },
        { selector: 'import', format: ['camelCase', 'PascalCase'] },
        { selector: 'variable', format: ['camelCase', 'UPPER_CASE'] },
        { selector: 'typeLike', format: ['PascalCase'] },
        // Keys are dictated by APIs, manifests, HTTP headers and lint rule names.
        { selector: ['objectLiteralProperty', 'typeProperty'], format: null },
      ],
      '@typescript-eslint/no-magic-numbers': [
        'error',
        { ignore: [-1, 0, 1], ignoreReadonlyClassProperties: true },
      ],

      // `x` and `y` are the standard names for coordinates; `z` is Zod's conventional namespace.
      'id-length': ['error', { properties: 'never', exceptions: ['z'] }],
      // Function declarations are hoisted, so reading top-down is safe.
      'no-use-before-define': 'off',
      '@typescript-eslint/no-use-before-define': ['error', { functions: false }],

      // Contradicts unicorn/consistent-arrow-return-style.
      'arrow-body-style': 'off',
      // `className` is a DOM property.
      'unicorn/no-keyword-prefix': ['error', { checkProperties: false }],

      // Covered by @typescript-eslint/naming-convention.
      camelcase: 'off',
      // Bans on ordinary language features; no-undefined also contradicts unicorn/no-null.
      'no-ternary': 'off',
      'no-continue': 'off',
      'no-undefined': 'off',
      // Key order is meaningful: tool schemas are sent to the model as written.
      'sort-keys': 'off',
      // DOM, Chrome and library types cannot be made deeply readonly.
      '@typescript-eslint/prefer-readonly-parameter-types': 'off',
      // Arbitrary size limits.
      'max-lines': 'off',
      'max-lines-per-function': 'off',
      'max-statements': 'off',
      '@typescript-eslint/max-params': 'off',
      // Need Chrome 134 and 140; the manifest supports Chrome 120.
      'unicorn/prefer-error-is-error': 'off',
      'unicorn/prefer-uint8array-hex': 'off',
      // Strips the Promise.resolve() that keeps promise-function-async and require-await both satisfied.
      'unicorn/no-useless-promise-resolve-reject': 'off',
      'unicorn/name-replacements': 'off',
      'unicorn/consistent-boolean-name': 'off',
      'unicorn/no-null': 'off',
    },
  },
  {
    plugins: { voran: voranRules },
    rules: { 'voran/no-comments': 'error' },
  },
  {
    plugins: { [COMMENTS]: comments },
    rules: {
      ...Object.fromEntries(
        Object.keys(comments.rules).map((name) => [`${COMMENTS}/${name}`, 'error']),
      ),
      // Rules that guard the tests cannot be turned off in a comment; change them here instead,
      // where CI's oracle-guard job asks for the oracle-change label.
      [`${COMMENTS}/no-restricted-disable`]: [
        'error',
        'vitest/*',
        'testing-library/*',
        'jest-dom/*',
        `${COMMENTS}/*`,
      ],
      // Disable directives stay allowed, each with a reason (require-description); inline rule
      // configuration (`/* eslint rule: off */`) and eslint-disable-line do not.
      [`${COMMENTS}/no-use`]: [
        'error',
        { allow: ['eslint-disable', 'eslint-enable', 'eslint-disable-next-line'] },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    rules: { 'no-restricted-syntax': ['error', ZOD_NAMESPACE_IMPORT, ...ZOD_VALIDATION] },
  },
  {
    // The one module allowed to import Zod directly.
    files: ['src/zod.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': 'off' },
  },
  {
    // Keeps every test running: no .only, .skip, x/f prefixes or .todo placeholders, also in the
    // shared test helpers and setup, and in the e2e smoke test.
    files: ['tests/**/*.ts', 'e2e/**/*.ts'],
    plugins: { vitest },
    rules: {
      'vitest/no-focused-tests': 'error',
      'vitest/no-disabled-tests': 'error',
      'vitest/warn-todo': 'error',
    },
  },
  {
    files: ['tests/**/*.test.ts', 'e2e/**/*.e2e.ts'],
    ...vitest.configs.all,
    rules: {
      ...vitest.configs.all.rules,
      // Missing from configs.all: no .todo placeholders. With prefer-todo (in configs.all) an empty test
      // is not allowed either.
      'vitest/warn-todo': 'error',
      'vitest/prefer-mock-return-shorthand': 'error',
      // Kept with an option: the alertSays helper (optionspage.test.ts) asserts through findByRole and
      // expect, so tests that call only alertSays still count as asserting.
      'vitest/expect-expect': ['error', { assertFunctionNames: ['expect', 'alertSays'] }],
      // Kept with an option: prefer-describe-function-title wants describe(fn) titles, which valid-title
      // rejects by default as a title that is not a string.
      'vitest/valid-title': ['error', { allowArguments: true }],
      // Off: vitest.config.ts sets expect.requireAssertions, which fails every test that ran no expect.
      // This rule would only add an expect.hasAssertions() line to tests with an expect in a callback or
      // loop, which checks the same.
      'vitest/prefer-expect-assertions': 'off',
      // Off: contradicts require-hook, which this config enables. Shared setup and teardown (storage,
      // stubbed globals, the DOM) must run in beforeEach/afterEach, and no-hooks bans those hooks.
      'vitest/no-hooks': 'off',
      // Off: the default limit of 5 expects per test is arbitrary. A test checks one behavior through
      // several of its effects (field value, input event, selection, cache); splitting those tests
      // would repeat the same setup without testing anything new.
      'vitest/max-expects': 'off',
    },
  },
  {
    files: ['tests/**/*.ts'],
    ...jestDom.configs['flat/all'],
  },
  {
    files: ['tests/**/*.ts'],
    plugins: { 'testing-library': testingLibrary },
    rules: {
      ...Object.fromEntries(
        Object.keys(testingLibrary.rules).map((name) => [`testing-library/${name}`, 'error']),
      ),
      // Keeps the DOM preset's rule options (userEvent calls are async, fireEvent calls are not).
      ...testingLibrary.configs['flat/dom'].rules,
      // Has no default for its required option.
      'testing-library/consistent-data-testid': [
        'error',
        { testIdPattern: '^[a-z0-9]+(-[a-z0-9]+)*$' },
      ],
      // Off: wants a framework package (such as the React one) instead of the plain DOM package; this
      // project uses no framework, so the DOM package is the right one.
      'testing-library/no-dom-import': 'off',
      // Off: contradicts prefer-explicit-assert, which this config enables. That rule wants
      // expect(getBy...).toBeInTheDocument(); this one bans exactly that.
      'testing-library/prefer-implicit-assert': 'off',
      // Off: describe and it callbacks already use two of the three allowed levels, so building a mocked
      // reply such as fix(text, key, fetchReturning(jsonResponse(toolUse(input)))) is too deep. Naming
      // each step in a variable would make those tests longer and no clearer.
      'unicorn/max-nested-calls': 'off',
      // Off: test data and expected values (offsets, counts, status codes) are literals by nature;
      // naming each one would hide the value the test checks.
      '@typescript-eslint/no-magic-numbers': 'off',
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/explicit-module-boundary-types': 'off',
    },
  },
  prettier,
);
