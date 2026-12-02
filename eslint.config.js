// Análise estática: regras do Expo (React, hooks, imports, TypeScript).
// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'coverage/*', '.expo/*', 'server/data/*', 'server/coverage/*'],
  },
  {
    rules: {
      // Nada de console.log esquecido no app; avisos e erros podem ficar.
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
      'no-eval': 'error',
      'no-implied-eval': 'error',
    },
  },
  {
    // Back-end: Node.js puro (o log é a saída do servidor).
    files: ['server/**/*.js', 'scripts/**/*.js'],
    languageOptions: { globals: globals.node },
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/*.test.{ts,tsx}', 'jest.setup.tsx', 'src/test-utils/**'],
    languageOptions: { globals: globals.jest },
    rules: {
      // jest.mock/isolateModules precisam de require(); componentes auxiliares dos testes expõem o hook.
      '@typescript-eslint/no-require-imports': 'off',
      'react-hooks/immutability': 'off',
    },
  },
]);
