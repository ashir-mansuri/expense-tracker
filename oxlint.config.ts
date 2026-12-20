import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: { ...cloudflare.env, browser: true, serviceworker: true },
  // pdf.min.mjs and its worker are vendored copies of pdf.js, not our code.
  ignorePatterns: [...cloudflare.ignorePatterns, 'pdf.min.mjs', 'pdf.worker.min.mjs'],
  // Baseline: every rule that fails today is off, so lint passes. Turn them back on
  // one at a time with their fixes. The number after each rule is how many findings it had.
  rules: {
    // Worth a look first: these can hide real bugs.
    'typescript/no-floating-promises': 'off', // 15
    'no-useless-assignment': 'off', // 11
    'typescript/no-misused-promises': 'off', // 5
    'no-promise-executor-return': 'off', // 3
    'no-unused-vars': 'off', // 2
    'no-control-regex': 'off', // 2
    'typescript/require-array-sort-compare': 'off', // 2
    'no-unused-expressions': 'off', // 1
    'no-empty': 'off', // 1
    'preserve-caught-error': 'off', // 1
    'eqeqeq': 'off', // 1
    'no-misleading-character-class': 'off', // 1
    'typescript/use-unknown-in-catch-callback-variable': 'off', // 1
    // Style only.
    'curly': 'off', // 950
    'unicorn/prefer-string-replace-all': 'off', // 109
    'unicorn/numeric-separators-style': 'off', // 52
    'unicorn/consistent-function-scoping': 'off', // 35
    'no-useless-escape': 'off', // 33
    'unicorn/prefer-at': 'off', // 29
    'unicorn/catch-error-name': 'off', // 19
    'unicorn/prefer-number-properties': 'off', // 13
    'prefer-const': 'off', // 11
    'no-console': 'off', // 11
    'unicorn/prefer-dom-node-append': 'off', // 9
    'unicorn/prefer-native-coercion-functions': 'off', // 8
    '@nkzw/no-instanceof': 'off', // 7
    'no-var': 'off', // 5
    'unicorn/prefer-string-raw': 'off', // 5
    'unicorn/prefer-single-call': 'off', // 4
    'unicorn/prefer-set-has': 'off', // 3
    'import/no-namespace': 'off', // 3
    'quality/no-array-filter-map': 'off', // 2
    'quality/no-conditional-empty-object-spread': 'off', // 2
    'unicorn/prefer-optional-catch-binding': 'off', // 1
    'unicorn/prefer-structured-clone': 'off', // 1
    'prefer-object-has-own': 'off', // 1
    'unicorn/prefer-array-some': 'off', // 1
  },
});
