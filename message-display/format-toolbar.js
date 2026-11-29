(function (root) {
  "use strict";

  function create(document, text, run, actions) {
    const toolbar = document.createElement("div");
    toolbar.id = "ios-notes-format-toolbar";
    toolbar.setAttribute("role", "toolbar");
    toolbar.setAttribute("aria-label", text("formatToolbar", "Text formatting"));
    toolbar.contentEditable = "false";
    const controls = [];
    const squareButtons = new Set([
      "undo", "redo", "bold", "underline", "italic", "strikeThrough",
      "outdent", "indent", "link", "image", "table", "insertHorizontalRule", "fullscreen",
    ]);
    function group() {
      const element = document.createElement("span");
      element.className = "ios-notes-format-group";
      toolbar.append(element);
      return element;
    }
    function button(parent, id, label, glyph, fn) {
      const element = document.createElement("button");
      element.type = "button";
      element.id = `ios-notes-format-${id}`;
      if (squareButtons.has(id)) element.classList.add("ios-notes-format-square");
      element.textContent = glyph;
      element.title = label;
      element.setAttribute("aria-label", label);
      element.addEventListener("mousedown", event => event.preventDefault());
      element.addEventListener("click", fn);
      parent.append(element);
      controls.push(element);
      return element;
    }
    function select(parent, id, label, options, command) {
      const element = document.createElement("select");
      element.id = `ios-notes-format-${id}`;
      element.title = label;
      element.setAttribute("aria-label", label);
      for (const [value, name] of options) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = name;
        element.append(option);
      }
      element.addEventListener("change", () => { if (element.value) command ? run(command, element.value) : run(element.value); });
      parent.append(element);
      controls.push(element);
    }
    function command(parent, id, label, glyph, commandName = id) {
      button(parent, id, label, glyph, () => run(commandName));
    }

    let g = group();
    button(g, "markdown", text("markdownOpen", "Insert Markdown"), "MD", actions.markdown);
    g = group();
    command(g, "undo", text("formatUndo", "Undo"), "↶");
    command(g, "redo", text("formatRedo", "Redo"), "↷");
    g = group();
    select(g, "block", text("formatBlock", "Paragraph format"), [
      ["", text("formatBlock", "Paragraph format")], ["p", text("formatParagraph", "Paragraph")],
      ["h1", text("formatHeading1", "Heading 1")], ["h2", text("formatHeading2", "Heading 2")],
      ["h3", text("formatHeading3", "Heading 3")], ["blockquote", text("formatQuote", "Quote")],
      ["pre", text("formatCodeBlock", "Code block")],
    ], "formatBlock");
    select(g, "font-size", text("formatFontSize", "Font size"), [
      ["", text("formatFontSize", "Font size")], ...[1, 2, 3, 4, 5, 6, 7].map(size => [String(size), String(size)]),
    ], "fontSize");
    g = group();
    command(g, "bold", text("formatBold", "Bold"), "B");
    command(g, "underline", text("formatUnderline", "Underline"), "U");
    command(g, "italic", text("formatItalic", "Italic"), "I");
    command(g, "strikeThrough", text("formatStrike", "Strikethrough"), "S̶");
    g = group();
    for (const [id, label, commandName] of [
      ["text-color", text("formatTextColor", "Text color"), "foreColor"],
      ["highlight-color", text("formatHighlight", "Highlight color"), "hiliteColor"],
    ]) {
      const wrapper = document.createElement("label");
      wrapper.className = "ios-notes-format-color";
      wrapper.title = label;
      wrapper.textContent = id === "text-color" ? "A" : "▧";
      const input = document.createElement("input");
      input.type = "color";
      input.id = `ios-notes-format-${id}`;
      input.value = id === "text-color" ? "#000000" : "#ffff00";
      input.setAttribute("aria-label", label);
      input.addEventListener("change", () => run(commandName, input.value));
      wrapper.append(input);
      g.append(wrapper);
      controls.push(input);
    }
    g = group();
    select(g, "alignment", text("formatAlignment", "Alignment"), [
      ["", text("formatAlignment", "Alignment")], ["justifyLeft", text("formatAlignLeft", "Left")],
      ["justifyCenter", text("formatAlignCenter", "Center")], ["justifyRight", text("formatAlignRight", "Right")],
      ["justifyFull", text("formatAlignJustify", "Justify")],
    ], null);
    command(g, "insertUnorderedList", text("formatBullets", "Bulleted list"), "• ≡");
    command(g, "insertOrderedList", text("formatNumbered", "Numbered list"), "1. ≡");
    command(g, "outdent", text("formatOutdent", "Decrease indent"), "⇤");
    command(g, "indent", text("formatIndent", "Increase indent"), "⇥");
    g = group();
    button(g, "link", text("formatLink", "Insert link"), "🔗", actions.link);
    button(g, "image", text("imageAdd", "Insert image"), "▧", actions.image);
    button(g, "table", text("formatTable", "Insert table"), "▦", actions.table);
    command(g, "insertHorizontalRule", text("formatDivider", "Insert divider"), "―");
    g = group();
    command(g, "removeFormat", text("formatClear", "Remove formatting"), "Tx");
    button(g, "source", text("formatSource", "HTML source"), "</>", actions.source);
    button(g, "fullscreen", text("formatFullscreen", "Expand editor"), "⛶", actions.fullscreen);
    function sync(selection, surface) {
      if (!selection?.rangeCount || !surface.contains(selection.anchorNode) || !surface.contains(selection.focusNode)) return;
      const range = selection.getRangeAt(0);
      function blockAt(node, offset, end) {
        if (node?.nodeType === 1 && node.childNodes.length) {
          const index = end ? offset - 1 : offset;
          node = node.childNodes[index] || node;
        }
        const element = node?.nodeType === 1 ? node : node?.parentElement;
        const block = element?.closest("h1,h2,h3,h4,h5,h6,p,div,blockquote,pre,li,td,th");
        return block && surface.contains(block) ? block : null;
      }
      const startBlock = blockAt(range.startContainer, range.startOffset, false);
      const endBlock = range.collapsed ? startBlock : blockAt(range.endContainer, range.endOffset, true);
      const sameBlock = Boolean(startBlock && startBlock === endBlock);
      function queryValue(commandName) {
        try { return String(document.queryCommandValue(commandName) || "").trim().toLowerCase(); }
        catch { return ""; }
      }
      function setValue(id, value) {
        const selectElement = toolbar.querySelector(`#ios-notes-format-${id}`);
        if (document.activeElement === selectElement) return;
        selectElement.value = [...selectElement.options].some(option => option.value === value) ? value : "";
      }
      let block = sameBlock ? queryValue("formatBlock").replace(/[<>]/g, "") : "";
      if (!block && sameBlock) block = startBlock.localName;
      if (["div", "li", "td", "th", "normal"].includes(block)) block = "p";
      setValue("block", block);
      setValue("font-size", sameBlock ? queryValue("fontSize") : "");
      const alignments = ["justifyLeft", "justifyCenter", "justifyRight", "justifyFull"];
      let active = [];
      if (sameBlock) {
        try { active = alignments.filter(name => document.queryCommandState(name) === true); }
        catch { active = []; }
      }
      setValue("alignment", active.length === 1 ? active[0] : "");
    }
    return { toolbar, controls, sync };
  }
  root.iosNotesFormatToolbar = { create };
})(globalThis);
