import test from "node:test";
import assert from "node:assert/strict";
import { validBody, validSpecs, tidyBody, bodyText } from "../lib/product-content.ts";

test("a body is a closed list of blocks: no HTML, no unknown keys, no unsafe links", () => {
  assert.equal(validBody([{ t: "p", c: [{ text: "Salom", b: true }] }, { t: "ul", items: [[{ text: "bir" }]] }]), true);
  assert.equal(validBody([{ t: "script", c: [{ text: "x" }] }]), false);
  assert.equal(validBody([{ t: "p", c: [{ text: "x", style: "color:red" }] }]), false);
  assert.equal(validBody([{ t: "p", c: [{ text: "x", href: "javascript:alert(1)" }] }]), false);
  assert.equal(validBody([{ t: "p", c: [{ text: "x", href: "/catalog" }] }]), true);
  assert.equal(validBody("<p>x</p>"), false);
});

test("specs are titled sections of label and value rows", () => {
  assert.equal(validSpecs([{ title: "Ekran", rows: [{ label: "Diagonal", value: "6,3 dyuym" }] }]), true);
  assert.equal(validSpecs([{ title: "Ekran", rows: [{ label: "Diagonal" }] }]), false);
  assert.equal(validSpecs([{ title: "Ekran", rows: [], extra: 1 }]), false);
});

test("tidying merges equal runs, drops empty blocks, and plain text reads lists as bullets", () => {
  const body = tidyBody([{ t: "p", c: [{ text: "a" }, { text: "b" }] }, { t: "p", c: [{ text: "  " }] }, { t: "ul", items: [[{ text: "x" }]] }]);
  assert.deepEqual(body, [{ t: "p", c: [{ text: "ab" }] }, { t: "ul", items: [[{ text: "x" }]] }]);
  assert.match(bodyText(body), /ab[\s\S]*• x/);
});
