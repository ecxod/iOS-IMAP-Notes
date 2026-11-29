(function (root) {
  "use strict";
  function escapeText(value) {
    return String(value || "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
  }
  function convert(value) {
    const parser = new root.marked.Marked({
      gfm: true,
      breaks: true,
      renderer: {
        html({ text }) { return escapeText(text); },
        image({ text }) { return escapeText(text ? `[Image: ${text}]` : "[Image]"); },
        checkbox({ checked }) { return checked ? "☑ " : "☐ "; },
      },
    });
    return parser.parse(String(value || ""));
  }
  root.iosNotesMarkdown = { convert };
})(globalThis);
