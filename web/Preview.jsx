import { layouts, flows } from "../packages/templates/index.mjs";
import { seed } from "../server/seed.mjs";
import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Copy, Minus, Plus } from "lucide-react";
import { paginate } from "./paginate.mjs";
import "./preview.css";

const mm = 96 / 25.4;
const pt = 96 / 72;
const fonts = {
  "Instrument Sans":
    '"Instrument Sans Variable", "Instrument Sans", sans-serif',
  Inter: '"Inter Variable", Inter, sans-serif',
  "Source Serif 4": '"Source Serif 4 Variable", "Source Serif 4", serif',
};

// Font scale, inter-block spacing and weight are applied before measurement.
const metrics = {
  header: [2.45, 0, 720],
  subtitle: [1.22, 0.48, 640],
  contact: [0.95, 0.45, 450],
  section: [1.29, 1.45, 680],
  role: [1.08, 0.92, 660],
  paragraph: [1, 0.48, 440],
  bullet: [1, 0.5, 440],
};
function rowsFor(nodes, defaults) {
  const rows = [];
  function visit(node, inherited) {
    if (node.hidden) return;
    const { type, id, text, children = [] } = node;
    const style = { ...inherited, ...node.style };
    const [scale, space, weight] = metrics[type] ?? metrics.paragraph;
    const accent = type === "section" || type === "subtitle";
    if (text?.trim())
      rows.push({
        id,
        type,
        text,
        keep: ["header", "subtitle", "section", "role"].includes(type),
        before: space * style.gap * pt,
        style: {
          fontFamily: fonts[style.font] ?? fonts["Instrument Sans"],
          fontSize: style.size * pt * scale,
          fontWeight: weight,
          textAlign: style.align,
          color:
            node.style?.color ??
            (accent ? style.color : type === "contact" ? "#455b57" : "#172c29"),
        },
      });
    children.forEach((child) => visit(child, style));
  }
  nodes.forEach((node) => visit(node, defaults));
  return rows;
}

function Block({ row, selected, onSelect }) {
  const { id, type, text, style, before } = row;
  const separator =
    type === "role" && !row.fragment ? text.lastIndexOf("|") : -1;
  return (
    <div
      className={`sheet-block sheet-${type}`}
      data-block-id={id}
      data-mark={
        type === "role"
          ? Array.from(text.split("|")[0].split(",").at(-1).trim())[0]
          : undefined
      }
      style={{ ...style, marginTop: before }}
      {...(onSelect && {
        role: "button",
        tabIndex: 0,
        "aria-pressed": selected,
        onClick: () => onSelect(id),
        onKeyDown(event) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onSelect(id);
          }
        },
      })}
    >
      {separator < 0 ? (
        text
      ) : (
        <>
          <span>{text.slice(0, separator).trim()}</span>
          <span className="sheet-dates">
            {text.slice(separator + 1).trim()}
          </span>
        </>
      )}
    </div>
  );
}

// Only oversized blocks need a search. Use a detached copy in the same measurement
// container so the live React nodes keep their text, focus and event handlers.
function splitBlock(element, row, capacity) {
  const copy = element.cloneNode(false);
  element.after(copy);
  try {
    const chars = Array.from(row.text);
    let low = 0,
      high = chars.length;
    const measure = (text) => {
      copy.textContent = text;
      return copy.getBoundingClientRect().height;
    };
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (measure(chars.slice(0, mid).join("")) <= capacity) low = mid;
      else high = mid;
    }
    let cut = chars.slice(0, low).join("").length;
    const space = row.text.slice(0, cut).search(/\s\S*$/u);
    if (space > cut * 0.8) cut = space + 1;
    return [row.text.slice(0, cut), row.text.slice(cut)].map((text) => ({
      ...row,
      text,
      fragment: true,
      height: measure(text),
    }));
  } finally {
    copy.remove();
  }
}

function compose(children, design, photo) {
  const layout = layouts[design.layout];
  const regions = layout ? flows(children, layout) : [[], children, []];
  const groups = regions.map((nodes) => rowsFor(nodes, design));
  const side = groups[2].length ? layout.side : undefined;
  const ratio = layout?.ratio ?? 0.34;
  const small = ratio + "fr",
    large = 1 - ratio + "fr";
  const letter = design.paper === "Letter";
  const width = letter ? 816 : 210 * mm,
    height = letter ? 1056 : 297 * mm,
    padding = design.margin * mm;
  const style = {
    width,
    height,
    padding,
    "--tone": design.color,
    "--inset": padding + "px",
    "--tracks":
      side === "left"
        ? small + " " + large
        : side
          ? large + " " + small
          : "1fr",
  };
  return {
    groups,
    portrait: layout?.photo && groups[0].some((row) => row.type === "header"),
    photo,
    style,
    attributes: {
      "data-layout": layout?.family,
      "data-logos": layout?.logos,
      "data-heading": layout?.heading,
      "data-side": side,
      "data-banner": layout?.banner,
      "data-panel": side && layout.panel,
      "data-motif": layout?.motif,
    },
  };
}

function Sheet({
  model,
  groups,
  measure,
  scale,
  onSelect,
  onCopyBlock,
  selectedId,
  thumbnail,
}) {
  const region = (index) =>
    groups[index].map((row, i) => {
      const block = (
        <Block
          key={row.id}
          row={thumbnail && !i ? { ...row, before: 0 } : row}
          selected={selectedId === row.id}
          onSelect={onSelect}
        />
      );
      if (!onCopyBlock) return block;
      return (
        <div className="sheet-action" key={row.id}>
          {block}
          <button
            type="button"
            className="sheet-copy"
            aria-label={"Copy block: " + row.text.slice(0, 60)}
            title="Copy block"
            onClick={() => onCopyBlock(row.id)}
          >
            <Copy size={16} />
          </button>
        </div>
      );
    });
  return (
    <div
      {...model.attributes}
      ref={measure}
      aria-hidden={measure || thumbnail ? true : undefined}
      className={"resume-sheet" + (measure ? " sheet-probe" : "")}
      style={{
        ...model.style,
        height: measure ? "auto" : model.style.height,
        transform: scale ? "scale(" + scale + ")" : undefined,
      }}
    >
      <div
        className="sheet-top"
        data-portrait={model.portrait && !!groups[0].length}
      >
        {region(0)}
        {model.portrait && !!groups[0].length && (
          <div className="sheet-portrait" aria-hidden="true">
            {model.photo ? (
              <img src={model.photo} alt="" />
            ) : (
              model.groups[0]
                .find((row) => row.type === "header")
                .text.trim()
                .split(/\s+/)
                .slice(0, 2)
                .map((word) => Array.from(word)[0])
                .join("")
            )}
          </div>
        )}
      </div>
      <div className="sheet-columns">
        <div className="sheet-main">{region(1)}</div>
        <div className="sheet-side">{region(2)}</div>
      </div>
    </div>
  );
}

const example = seed(true).drafts[0].children;
export function TemplatePreview({ design }) {
  const model = compose(example, design);
  return <Sheet model={model} groups={model.groups} thumbnail />;
}

export default function Preview({
  draft,
  selectedId,
  onSelect,
  onCopyBlock,
  readonly = false,
}) {
  const design = {
    font: "Instrument Sans",
    gap: 14,
    size: 11,
    color: "#006b58",
    align: "left",
    margin: 16,
    paper: "A4",
    ...draft.design,
  };
  const letter = design.paper === "Letter";
  const model = useMemo(
    () => compose(draft.children, design, draft.photo),
    [draft.children, draft.design, draft.photo],
  );
  const { width, height, padding } = model.style;
  const probe = useRef(null);
  const viewport = useRef(null);
  const [pages, setPages] = useState([[[], [], []]]);
  const [{ width: viewWidth, height: viewHeight }, setViewport] = useState({
    width: 0,
    height: 0,
  });
  const [zoom, setZoom] = useState(null);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setViewport(entry.contentRect),
    );
    observer.observe(viewport.current);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const container = probe.current;
    function refresh() {
      const [top, columns] = container.children;
      const full = height - 2 * padding - 2;
      function flow(region, index, capacity = full) {
        const elements = Array.from(region.children);
        const measured = model.groups[index].map((row, i) => ({
          ...row,
          index: i,
          height: elements[i].getBoundingClientRect().height,
        }));
        return paginate(
          measured,
          full,
          (row, room) => splitBlock(elements[row.index], row, room),
          capacity,
        );
      }
      const tops = flow(top, 0);
      const first =
        full -
        Math.max(
          model.portrait ? 88 : 0,
          tops.at(-1).reduce((sum, row) => sum + row.before + row.height, 0),
        ) -
        (tops.at(-1).length ? 30 : 0);
      const room = first < full * 0.25 ? 0 : first;
      const main = flow(columns.children[0], 1, room);
      const side = flow(columns.children[1], 2, room);
      const result = tops.slice(0, -1).map((rows) => [rows, [], []]);
      for (let i = 0; i < Math.max(main.length, side.length); i++)
        result.push([i ? [] : tops.at(-1), main[i] ?? [], side[i] ?? []]);
      setPages(result);
    }
    refresh();
    const observer = new ResizeObserver(refresh);
    observer.observe(container);
    document.fonts.addEventListener("loadingdone", refresh);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", refresh);
    };
  }, [model, height, padding]);

  const fitWidth = (viewWidth - (viewWidth > 600 ? 112 : 32)) / width;
  // Taller screens can show whole pages. Keep short laptop layouts legible.
  const fitHeight =
    viewWidth > 600 ? Math.max(0.72, (viewHeight - 5) / height) : 1;
  const fit = Math.min(1, fitHeight, Math.max(0.1, fitWidth));
  const scale = zoom ?? fit;
  const changeZoom = (delta) =>
    setZoom(Math.max(0.2, Math.min(2, +(scale + delta).toFixed(2))));
  const paper = (page, interactive) => (
    <Sheet
      model={model}
      groups={page}
      scale={interactive ? scale : undefined}
      selectedId={selectedId}
      onCopyBlock={interactive ? onCopyBlock : undefined}
      onSelect={interactive && !readonly ? onSelect : undefined}
    />
  );
  return (
    <div className="resume-preview">
      <div
        className="preview-bar"
        style={{ maxWidth: Math.max(width * fit, 340) }}
      >
        <span>
          {design.paper} &nbsp;/&nbsp; {pages.length}{" "}
          {pages.length === 1 ? "page" : "pages"}
        </span>
        <span className="preview-fit" aria-live="polite">
          {pages.length === 1
            ? "Fits on one page"
            : "Flows to page " + pages.length}
        </span>
        <div className="preview-zoom">
          <button
            type="button"
            aria-label="Zoom out"
            disabled={scale <= 0.2}
            onClick={() => changeZoom(-0.1)}
          >
            <Minus size={16} />
          </button>
          <button
            type="button"
            title="Reset zoom"
            aria-label="Reset zoom"
            onClick={() => setZoom(null)}
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={scale >= 2}
            onClick={() => changeZoom(0.1)}
          >
            <Plus size={16} />
          </button>
        </div>
      </div>
      <div className="preview-scroll" ref={viewport}>
        {viewWidth > 0 &&
          pages.map((page, i) => (
            <div
              className="preview-frame"
              key={i}
              style={{ width: width * scale, height: height * scale }}
            >
              {paper(page, true)}
            </div>
          ))}
      </div>
      {createPortal(
        <>
          <style>{`@page {size: ${letter ? "letter" : "A4"}; margin: 0;}`}</style>
          <Sheet model={model} groups={model.groups} measure={probe} />
          <div className="paper-output">
            {pages.map((page, i) => (
              <React.Fragment key={i}>{paper(page, false)}</React.Fragment>
            ))}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
