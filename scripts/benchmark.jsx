import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import Preview from "../web/Preview.jsx";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/inter";
import "@fontsource-variable/source-serif-4";
const root = createRoot(document.querySelector("#root"));
window.showDraft = async (draft) => {
  flushSync(() =>
    root.render(<Preview draft={draft} readonly onCopyBlock={() => {}} />),
  );
  await document.fonts.ready;
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done)),
  );
  const pages = [...document.querySelectorAll(".preview-frame .resume-sheet")];
  const overflow = [];
  for (const sheet of pages) {
    const box = sheet.getBoundingClientRect();
    for (const el of sheet.querySelectorAll(".sheet-block")) {
      const b = el.getBoundingClientRect();
      if (
        b.left < box.left - 1 ||
        b.top < box.top - 1 ||
        b.right > box.right + 1 ||
        b.bottom > box.bottom + 1 ||
        el.scrollWidth > el.clientWidth + 2
      )
        overflow.push(el.dataset.blockId);
    }
  }
  return {
    pages: pages.length,
    print: document.querySelectorAll(".paper-output .resume-sheet").length,
    overflow,
  };
};
