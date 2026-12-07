import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jestDom from 'eslint-plugin-jest-dom';
import testingLibrary from 'eslint-plugin-testing-library';
import unicorn from 'eslint-plugin-unicorn';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // The eval/ directory holds a Node script that runs the model eval against the real API, not extension code.
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'eval/*.mjs'] },
  js.configs.all,
  tseslint.configs.all,
  unicorn.configs.all,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['*.mjs', '*.js', 'vitest.config.ts'] },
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
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'zod',
              message:
                "Import `z` from src/zod.ts, which turns off Zod's eval probe (blocked by the extension CSP).",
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
    // The one module allowed to import Zod directly.
    files: ['src/zod.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': 'off' },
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
      // Wants a framework package instead of the plain DOM one; this project uses no framework.
      'testing-library/no-dom-import': 'off',
      // Contradicts prefer-explicit-assert.
      'testing-library/prefer-implicit-assert': 'off',
      'unicorn/max-nested-calls': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
      // Test data and expected values are literals by nature.
      '@typescript-eslint/no-magic-numbers': 'off',
    },
  },
  {
    files: ['**/*.js', '**/*.mjs'],
    ...tseslint.configs.disableTypeChecked,
    rules: {
      ...tseslint.configs.disableTypeChecked.rules,
      '@typescript-eslint/explicit-function-return-type': 'off',
    },
  },
  prettier,
);
