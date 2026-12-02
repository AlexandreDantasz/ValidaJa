/**
 * Testes do app (Jest + jest-expo + Testing Library). Os testes do back-end
 * ficam em server/test e rodam com `node --test` (npm run test:server).
 */
module.exports = {
  preset: 'jest-expo',
  setupFiles: ['<rootDir>/jest.setup.tsx'],
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/server/'],
  clearMocks: true,
  // Folhas de estilo da versão web não fazem sentido no Jest.
  moduleNameMapper: { '\\.css$': '<rootDir>/src/test-utils/estilo-vazio.js' },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    // Telas de rota (expo-router): verificadas pelos roteiros de teste manuais das etapas 3 a 7.
    '!src/app/**',
    // Animação da splash e variações só para web: sem lógica de negócio.
    '!src/components/animated-icon*.tsx',
    '!src/**/*.web.{ts,tsx}',
    // Tipos e seed de exemplo (dados estáticos).
    '!src/types/**',
    '!src/**/*.test.{ts,tsx}',
    '!src/test-utils/**',
  ],
  coverageReporters: ['text', 'text-summary', 'lcov'],
  coverageThreshold: {
    global: { statements: 70, branches: 70, functions: 70, lines: 70 },
  },
};
