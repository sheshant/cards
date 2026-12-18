// Guards against shipping the local test sign-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("the deployed server config never turns on test sign-in", () => {
  const jsonc = readFileSync(new URL("../server/wrangler.jsonc", import.meta.url), "utf8");
  const withoutComments = jsonc.replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(withoutComments, /DEV_AUTH/);
});

test("the local test settings stay out of git", () => {
  const ignore = readFileSync(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(ignore, /\.env\*/);
  assert.match(ignore, /\/server\/\.dev\.vars/);
});
