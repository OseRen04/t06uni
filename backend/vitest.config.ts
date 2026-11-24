import { defineConfig } from "vitest/config";

// テストは開発用の DB とは別の campus_navi_test を使う(test/globalSetup.ts が毎回作り直す)
const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgres://campus_navi:campus_navi@localhost:5432/campus_navi_test";

export default defineConfig({
  test: {
    env: { DATABASE_URL: TEST_DATABASE_URL, APP_ENV: "test" },
    globalSetup: ["test/globalSetup.ts"],
    fileParallelism: false,
  },
});
