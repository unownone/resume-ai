import { layouts, flows } from "../packages/templates/index.mjs";
import {
  plainInlineText,
  richTextForNode,
  sliceInlineRuns,
} from "../packages/domain/rich-text.mjs";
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
  experience: [1.22, 0.48, 640],
  contact: [0.95, 0.45, 450],
  section: [1.29, 1.45, 680],
  role: [1.08, 0.92, 660],
  paragraph: [1, 0.48, 440],
  bullet: [1, 0.5, 440],
};
const markerText = {
  bullet: "•",
  circle: "◦",
  square: "▪",
  dash: "–",
  none: "",
};
const settings = {
  font: (value) => Object.hasOwn(fonts, value),
  align: (value) => ["left", "center", "right", "justify"].includes(value),
  color: (value) => typeof value === "string" && /^#[0-9a-f]{6}$/iu.test(value),
};
const bounded = (value, min, max, fallback) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max
    ? value
    : fallback;

function rowsFor(nodes, defaults) {
  const rows = [];
  function visit(node, inherited, parentTypography, inheritedList) {
    if (node.hidden) return;
    const { type, id, children = [] } = node;
    const style = { ...inherited, ...node.style };
    const typography = { ...parentTypography, ...node.typography };
    const [scale, space, weight] = metrics[type] ?? metrics.paragraph;
    const accent = ["section", "subtitle", "experience"].includes(type);
    const runs = richTextForNode(node);
    const text = plainInlineText(runs);
    const list =
      type === "list"
        ? { style: { ...inheritedList?.style, ...node.listStyle }, number: 0 }
        : inheritedList;
    if (text.trim()) {
      if (type === "bullet" && list) list.number++;
      const listStyle =
        type === "bullet" ? { ...list?.style, ...node.listStyle } : null;
      const marker = listStyle
        ? listStyle.marker === "decimal"
          ? String(list?.number || 1) + "."
          : Object.hasOwn(markerText, listStyle.marker)
            ? markerText[listStyle.marker]
            : markerText.bullet
        : undefined;
      const font = settings.font(typography.font)
        ? typography.font
        : style.font;
      const fontWeight = bounded(typography.weight, 100, 900, weight);
      const color = settings.color(typography.color)
        ? typography.color
        : node.style?.color;
      const align = settings.align(typography.align)
        ? typography.align
        : style.align;
      rows.push({
        id,
        type,
        text,
        runs,
        marker,
        localColor: Boolean(color),
        localWeight: fontWeight !== weight,
        localAlign: settings.align(typography.align),
        keep: ["header", "subtitle", "section", "experience", "role"].includes(
          type,
        ),
        before:
          (listStyle
            ? bounded(listStyle.gap, 0, 40, space * style.gap)
            : space * style.gap) * pt,
        style: {
          fontFamily: fonts[font] ?? fonts["Instrument Sans"],
          fontSize: bounded(typography.size, 6, 60, style.size * scale) * pt,
          fontWeight,
          "--text-weight": fontWeight,
          fontSynthesis: typography.italic ? "style" : undefined,
          fontStyle: typography.italic === true ? "italic" : undefined,
          lineHeight: bounded(typography.lineHeight, 1, 3),
          textDecorationLine:
            [
              typography.underline && "underline",
              typography.strike && "line-through",
            ]
              .filter(Boolean)
              .join(" ") || undefined,
          textAlign: align,
          color:
            color ??
            (accent ? style.color : type === "contact" ? "#455b57" : "#172c29"),
          ...(listStyle && {
            "--marker-indent":
              bounded(
                listStyle.indent,
                0,
                8,
                marker === "" ? 0 : listStyle.marker === "decimal" ? 1.9 : 1.15,
              ) + "em",
            "--marker-color": settings.color(listStyle.color)
              ? listStyle.color
              : undefined,
          }),
        },
      });
    }
    // Moving a legacy sibling under a new employer/role must not turn
    // its local heading typography into a formatting override for all bullets.
    const sharesStyle = type === "section" || type === "header";
    children.forEach((child) =>
      visit(
        child,
        sharesStyle ? style : inherited,
        sharesStyle ? typography : parentTypography,
        list,
      ),
    );
  }
  nodes.forEach((node) => visit(node, defaults, {}, null));
  return rows;
}

const inlineTags = [
  ["strike", "s"],
  ["underline", "u"],
  ["italic", "em"],
  ["bold", "strong"],
];
function inlineGroups(runs) {
  const groups = [];
  for (const run of runs) {
    const last = groups.at(-1);
    if (run.href && last?.href === run.href) last.runs.push(run);
    else groups.push({ href: run.href, runs: [run] });
  }
  return groups;
}

function Inline({ runs }) {
  return inlineGroups(runs).map(({ href, runs: group }, i) => {
    const children = group.map(({ text, ...marks }, k) => (
      <React.Fragment key={k}>
        {inlineTags.reduce(
          (value, [mark, tag]) =>
            marks[mark] ? React.createElement(tag, null, value) : value,
          text,
        )}
      </React.Fragment>
    ));
    return href ? (
      <a
        key={i}
        href={href}
        onClick={(event) => event.stopPropagation()}
        target={/^https?:/i.test(href) ? "_blank" : undefined}
        rel="noopener noreferrer"
      >
        {children}
      </a>
    ) : (
      <React.Fragment key={i}>{children}</React.Fragment>
    );
  });
}

function Block({ row, selected, onSelect, reading = false }) {
  const { id, type, text, runs, style, before } = row;
  const separator =
    type === "role" && !row.fragment ? text.lastIndexOf("|") : -1;
  const linked = runs.some((run) => run.href);
  const beforeSeparator = text.slice(0, separator);
  const afterSeparator = text.slice(separator + 1);
  return (
    <div
      className={[
        "sheet-block",
        "sheet-" + type,
        onSelect && "sheet-selectable",
      ]
        .filter(Boolean)
        .join(" ")}
      data-block-id={id}
      data-marker={row.continuation ? "" : row.marker}
      data-local-color={row.localColor || undefined}
      data-local-weight={row.localWeight || undefined}
      data-local-align={row.localAlign || undefined}
      data-mark={
        type === "role"
          ? Array.from(text.split("|")[0].split(",").at(-1).trim())[0]
          : undefined
      }
      style={{
        ...style,
        marginTop: before,
        ...(reading && { "--public-row-size": style.fontSize + "px" }),
      }}
      {...(reading && (type === "header" || type === "section") && {
        role: "heading",
        "aria-level": type === "header" ? 1 : 2,
      })}
      {...(onSelect && {
        role: linked ? "group" : "button",
        tabIndex: 0,
        ...(linked
          ? { "aria-label": "Resume block: " + text.slice(0, 60) }
          : { "aria-pressed": selected }),
        "data-selected": selected || undefined,
        onClick: () => onSelect(id),
        onKeyDown(event) {
          if (
            event.target === event.currentTarget &&
            (event.key === "Enter" || event.key === " ")
          ) {
            event.preventDefault();
            onSelect(id);
          }
        },
      })}
    >
      {separator < 0 ? (
        <span>
          <Inline runs={runs} />
        </span>
      ) : (
        <>
          <span>
            <Inline
              runs={sliceInlineRuns(
                runs,
                beforeSeparator.length - beforeSeparator.trimStart().length,
                beforeSeparator.trimEnd().length,
              )}
            />
          </span>
          <span className="sheet-dates">
            <Inline
              runs={sliceInlineRuns(
                runs,
                separator +
                  1 +
                  afterSeparator.length -
                  afterSeparator.trimStart().length,
                text.trimEnd().length,
              )}
            />
          </span>
        </>
      )}
    </div>
  );
}

function appendMeasuredInline(element, runs) {
  const doc = element.ownerDocument;
  for (const { href, runs: group } of inlineGroups(runs)) {
    const parent = href ? doc.createElement("a") : element;
    if (href) {
      parent.href = href;
      element.append(parent);
    }
    for (const { text, ...marks } of group) {
      parent.append(
        inlineTags.reduce((node, [mark, tag]) => {
          if (!marks[mark]) return node;
          const wrapper = doc.createElement(tag);
          wrapper.append(node);
          return wrapper;
        }, doc.createTextNode(text)),
      );
    }
  }
}

// Measure the same styled runs that the visible fragment and print receive.
// Cutting rendered text rather than source Markdown preserves links and marks.
function splitBlock(element, row, capacity) {
  const copy = element.cloneNode(false);
  element.after(copy);
  try {
    const chars = Array.from(row.text);
    const offsets = [0];
    for (const char of chars) offsets.push(offsets.at(-1) + char.length);
    let low = 0;
    let high = chars.length;
    const measure = (start, end, continuation = row.continuation) => {
      copy.replaceChildren();
      if (continuation) copy.dataset.marker = "";
      else if (row.marker !== undefined) copy.dataset.marker = row.marker;
      const content = copy.ownerDocument.createElement("span");
      copy.append(content);
      appendMeasuredInline(content, sliceInlineRuns(row.runs, start, end));
      return copy.getBoundingClientRect().height;
    };
    while (low + 1 < high) {
      const mid = Math.floor((low + high) / 2);
      if (measure(0, offsets[mid]) <= capacity) low = mid;
      else high = mid;
    }
    let cut = offsets[low];
    const space = row.text.slice(0, cut).search(/\s\S*$/u);
    if (space > cut * 0.8) cut = space + 1;
    return [
      [0, cut],
      [cut, row.text.length],
    ].map(([start, end], i) => ({
      ...row,
      text: row.text.slice(start, end),
      runs: sliceInlineRuns(row.runs, start, end),
      fragment: true,
      continuation: row.continuation || i > 0,
      height: measure(start, end, row.continuation || i > 0),
    }));
  } finally {
    copy.remove();
  }
}

export function compose(children, design, photo) {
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
  reading,
}) {
  const region = (index) =>
    groups[index].map((row, i) => {
      const block = (
        <Block
          key={row.id}
          row={thumbnail && !i ? { ...row, before: 0 } : row}
          selected={selectedId === row.id}
          reading={reading}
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

// Shared typography and block renderer, without fixed paper dimensions or chrome.
export function PublicResumeDocument({ draft }) {
  const design = { ...defaultDesign, ...draft.design };
  const model = compose(draft.children, design, draft.photo);
  const continuous = {
    ...model,
    style: {
      ...model.style,
      width: "100%",
      maxWidth: model.style.width,
      height: "auto",
      padding: "var(--public-resume-inset)",
      "--inset": "var(--public-resume-inset)",
    },
  };
  return <Sheet model={continuous} groups={model.groups} reading />;
}

const defaultDesign = {
  font: "Instrument Sans",
  gap: 14,
  size: 11,
  color: "#006b58",
  align: "left",
  margin: 16,
  paper: "A4",
};

export default function Preview({
  draft,
  selectedId,
  onSelect,
  onCopyBlock,
  readonly = false,
}) {
  const design = { ...defaultDesign, ...draft.design };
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
