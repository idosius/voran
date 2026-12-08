const DIRECTIVE =
  /^\s*(?:eslint(?:-disable|-enable|-disable-next-line|-disable-line)?|global|globals|exported)\s/u;
const REFERENCE = /^\/\s*<reference\s/u;
const TYPE_TAG = /^@(?:type|param|returns|typedef|property|template|import|satisfies|overload)\b/u;

/**
@param {string} value
@returns {string[]}
*/
function jsDocLines(value) {
  return value
    .split('\n')
    .map((line) => line.replace(/^\s*\*?\s?/u, '').trim())
    .filter((line) => line !== '' && line !== '*');
}

/**
@param {import('estree').Comment} comment
@param {boolean} javaScript
@returns {boolean}
*/
function isAllowed(comment, javaScript) {
  if (comment.type === 'Line' && REFERENCE.test(comment.value)) {
    return true;
  }
  if (DIRECTIVE.test(comment.value)) {
    return true;
  }
  if (!javaScript || comment.type !== 'Block' || !comment.value.startsWith('*')) {
    return false;
  }
  const lines = jsDocLines(comment.value.slice(1));
  let inTag = false;
  for (const line of lines) {
    if (line.startsWith('@')) {
      inTag = TYPE_TAG.test(line);
      if (!inTag) {
        return false;
      }
    } else if (!inTag) {
      return false;
    }
  }
  return lines.length > 0;
}

/**
@type {import('eslint').Rule.RuleModule}
*/
const rule = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Disallow code comments; record decisions in docs/adr/ instead' },
    schema: [],
    messages: {
      noComment:
        'No code comments: delete it, file an issue for a workaround, or move the decision to docs/adr/ (ADR 0001).',
    },
  },
  /**
  @param {import('eslint').Rule.RuleContext} context
  @returns {import('eslint').Rule.RuleListener}
  */
  create(context) {
    const javaScript = /\.[cm]?js$/u.test(context.filename);
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (!isAllowed(comment, javaScript)) {
            context.report({
              loc: comment.loc ?? context.sourceCode.ast.loc,
              messageId: 'noComment',
            });
          }
        }
      },
    };
  },
};

export default { rules: { 'no-comments': rule } };
