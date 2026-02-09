module.exports = {
  testEnvironment: "node",
  coverageDirectory: "./coverage",
  collectCoverageFrom: [
    "services/**/*.js",
    "mixins/**/*.js",
    "middlewares/**/*.js",
    "utils/**/*.js",
    "!**/node_modules/**",
  ],
  testMatch: ["**/tests/**/*.spec.js", "**/tests/**/*.test.js"],
  verbose: true,
};
