import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

test("the CLI ships the same Apache license as the application", async () => {
  const load = path => readFile(new URL(path, import.meta.url), "utf8");
  const manifest = JSON.parse(await load("../package.json"));
  assert.equal(manifest.license, "Apache-2.0");
  assert.equal(await load("../LICENSE"), await load("../../../LICENSE"));
  assert.match(await load("../LICENSE"), /Version 2\.0, January 2004/);
  assert.match(await load("../NOTICE"), /Saqib Ayaz/);
  for (const file of ["LICENSE", "NOTICE"]) assert.ok(manifest.files.includes(file));
});
