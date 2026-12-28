module.exports = {
  preset: '@react-native/jest-preset',
  testMatch: ['**/tests/*.test.ts?(x)'],
  transform: {
    ...require('@react-native/jest-preset').transform,
    '\\.xml$': require.resolve('@react-native/jest-preset/jest/assetFileTransformer.js'),
  },
};
