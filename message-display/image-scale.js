(function (root) {
  "use strict";
  root.iosNotesImageScale = {
    dimensions(width, height, percent) {
      if (!Number.isFinite(percent) || percent <= 0 || percent > 1000) return null;
      return { width: Math.round(width * percent / 100), height: Math.round(height * percent / 100) };
    },
  };
})(globalThis);
