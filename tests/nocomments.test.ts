import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import plugin from '../eslint-rules/no-comments.js';
import tseslint from 'typescript-eslint';

function problems(code: string, filename = 'file.ts'): number[] {
  const linter = new Linter();
  return linter
    .verify(
      code,
      [
        {
          files: ['**'],
          languageOptions: { parser: tseslint.parser },
          plugins: { voran: plugin },
          rules: { 'voran/no-comments': 'error' },
        },
      ],
      { filename },
    )
    .filter((message) => message.ruleId === 'voran/no-comments')
    .map((message) => message.line);
}

describe('voran/no-comments', () => {
  it('reports line and block comments', () => {
    expect(problems('// note\nconst a = 1; /* why */\n/** Doc. */\nexport { a };\n')).toStrictEqual(
      [1, 2, 3],
    );
  });

  it('allows ESLint directives and triple-slash references', () => {
    expect(
      problems(
        '/// <reference types="node" />\n// eslint-disable-next-line no-console -- reason\nconsole.log(1);\n',
      ),
    ).toStrictEqual([]);
  });

  it('allows JSDoc type tags in JavaScript files only', () => {
    const typed =
      '/**\n@param {string} a\n@returns {string}\n*/\nexport function f(a) { return a; }\n';

    expect(problems(typed, 'file.mjs')).toStrictEqual([]);
    expect(problems(typed)).toStrictEqual([1]);
  });

  it('reports prose and non-type tags inside JSDoc in JavaScript files', () => {
    expect(
      problems('/**\nWhy this exists.\n@type {number}\n*/\nexport const a = 1;\n', 'file.js'),
    ).toStrictEqual([1]);
    expect(problems('/**\n@deprecated use b\n*/\nexport const a = 1;\n', 'file.js')).toStrictEqual([
      1,
    ]);
  });
});
