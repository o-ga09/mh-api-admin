import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiConfigError } from "../api/errors.ts";
import { dataSource } from "./source.ts";

test("defaults to the API", () => {
  assert.equal(dataSource({}), "api");
  assert.equal(dataSource({ ADMIN_DATA_SOURCE: "" }), "api");
  assert.equal(dataSource({ ADMIN_DATA_SOURCE: " API " }), "api");
});

test("mock is allowed outside production", () => {
  assert.equal(dataSource({ ADMIN_DATA_SOURCE: "mock" }), "mock");
  assert.equal(dataSource({ ADMIN_DATA_SOURCE: "mock", NODE_ENV: "development" }), "mock");
  assert.equal(dataSource({ ADMIN_DATA_SOURCE: "Mock", NODE_ENV: "test" }), "mock");
});

test("mock is refused in production, so fake data is never shown as real", () => {
  assert.throws(() => dataSource({ ADMIN_DATA_SOURCE: "mock", NODE_ENV: "production" }), (e) => e instanceof ApiConfigError && e.message.includes("本番"));
});

test("unknown values are a configuration error", () => {
  assert.throws(() => dataSource({ ADMIN_DATA_SOURCE: "fake" }), (e) => e instanceof ApiConfigError && e.message.includes("fake"));
});
