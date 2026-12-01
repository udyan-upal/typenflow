// Commit messages follow the rules in AGENTS.md: sentence case, imperative
// mood, no conventional-commit prefix. The `commit-msg` hook runs
// `commitlint --edit "$1"` from .husky/commit-msg.
//
// Check a message by hand with:
//   echo "Add a test for the secure-field guard" | pnpm exec commitlint

const CONVENTIONAL_PREFIX =
  /^(feat|fix|chore|docs|style|refactor|perf|test|build|ci|revert)(\([^)]+\))?!?:\s/i;

const noConventionalPrefix = ({ header }) => [
  !CONVENTIONAL_PREFIX.test(header ?? ''),
  'Drop the conventional-commit prefix (feat:, fix:, chore:). Say what changed, e.g. "Hide the pill when the window scrolls".',
];

const subjectCapital = ({ header }) => [
  /^[A-Z0-9]/.test(header ?? ''),
  'Start the subject with a capital letter (sentence case), e.g. "Add a test for the secure-field guard".',
];

const headerMaxLength = 72;
const bodyMaxLineLength = 100;

module.exports = {
  // Treat the whole first line as the subject so the built-in subject rules
  // work without a conventional-commit type/scope prefix.
  parserPreset: {
    parserOpts: {
      headerPattern: /^(.*)$/,
      headerCorrespondence: ['subject'],
    },
  },
  plugins: [
    {
      rules: {
        'no-conventional-prefix': noConventionalPrefix,
        'subject-capital': subjectCapital,
      },
    },
  ],
  rules: {
    'header-max-length': [2, 'always', headerMaxLength],
    'body-max-line-length': [1, 'always', bodyMaxLineLength],
    'subject-empty': [2, 'never'],
    'subject-full-stop': [2, 'never', '.'],
    'body-leading-blank': [2, 'always'],
    'footer-leading-blank': [2, 'always'],
    'no-conventional-prefix': [2, 'always'],
    'subject-capital': [2, 'always'],
  },
};
