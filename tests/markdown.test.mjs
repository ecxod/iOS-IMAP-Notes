import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

test("converts Markdown to formatted HTML without raw HTML or remote images", async () => {
  const context = vm.createContext({});
  for (const file of ["../message-display/vendor/marked.umd.js", "../message-display/markdown.js"]) {
    vm.runInContext(await readFile(new URL(file, import.meta.url), "utf8"), context);
  }
  const html = context.iosNotesMarkdown.convert("# Title\n\n- **Bold**\n- [x] Done\n\n<script>alert(1)</script>\n\n![remote](https://example.invalid/image.png)");
  assert.match(html, /<h1>Title<\/h1>/);
  assert.match(html, /<strong>Bold<\/strong>/);
  assert.match(html, /☑ Done/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script|<img/i);
});
