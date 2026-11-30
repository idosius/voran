import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import jestDom from 'eslint-plugin-jest-dom';
import testingLibrary from 'eslint-plugin-testing-library';
import unicorn from 'eslint-plugin-unicorn';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // eval/ holds a Node script that runs the model eval against the real API, not extension code.
  { ignores: ['dist/**', 'coverage/**', 'node_modules/**', 'eval/*.mjs'] },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  unicorn.configs.recommended,
  {
    languageOptions: {
      parserOptions: {
        projectService: { allowDefaultProject: ['*.mjs', '*.js', 'vitest.config.ts'] },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      eqeqeq: ['error', 'always'],
      'no-console': 'error',
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-restricted-properties': [
        'error',
        { property: 'innerHTML', message: 'Build DOM with createElement/textContent.' },
        { property: 'outerHTML', message: 'Build DOM with createElement/textContent.' },
        { property: 'insertAdjacentHTML', message: 'Build DOM with createElement/textContent.' },
      ],
      '@typescript-eslint/explicit-function-return-type': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/strict-boolean-expressions': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-unnecessary-condition': 'error',
      '@typescript-eslint/prefer-readonly': 'error',
      'unicorn/name-replacements': 'off',
      'unicorn/consistent-boolean-name': 'off',
      'unicorn/no-null': 'off',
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
      // Wants a framework package instead of @testing-library/dom; this project uses no framework.
      'testing-library/no-dom-import': 'off',
      // Contradicts prefer-explicit-assert.
      'testing-library/prefer-implicit-assert': 'off',
      'unicorn/max-nested-calls': 'off',
      '@typescript-eslint/no-non-null-assertion': 'off',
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
