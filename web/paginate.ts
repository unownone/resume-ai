export type PageRow = {
  height: number;
  before: number;
  keep?: boolean;
  pageBreakBefore?: boolean;
  explicitSpaceBefore?: boolean;
  text?: string;
};
type SplitRow<Row> = (row: Row, limit: number) => readonly (Row | undefined)[];

// Block dimensions are measured in unscaled CSS pixels. Never paginate from zoomed geometry.
export function paginate<Row extends PageRow>(
  rows: readonly Row[], full: number, split?: SplitRow<Row>, capacity = full,
): Row[][] {
  let page: Row[] = [];
  const pages: Row[][] = [page];
  let used = 0;
  const nextPage = () => {
    if (page.length || capacity !== full) {
      page = [];
      pages.push(page);
    }
    capacity = full;
    used = 0;
  };
  for (let index = 0; index < rows.length; index++) {
    let row = rows[index];
    if (row.pageBreakBefore && page.length) nextPage();
    if (
      capacity < full &&
      (capacity === 0 || (row.height > capacity && row.height <= full))
    )
      nextPage();
    // Keep a section heading with a role and its first bullet when possible.
    let group = row.height;
    for (let i = index; rows[i].keep && rows[i + 1]; i++) {
      const following = rows[i + 1];
      if (following.pageBreakBefore) break;
      if (group + following.before + following.height > capacity) {
        // Leave room for the first lines of a very long paragraph.
        if (following.height > capacity)
          group = Math.min(
            capacity,
            group + following.before + capacity * 0.15,
          );
        break;
      }
      group += following.before + following.height;
    }
    if (used && row.height <= capacity && used + row.before + group > capacity)
      nextPage();
    if (row.height > capacity && used + row.before > capacity * 0.85)
      nextPage();

    while (row.height > capacity) {
      const before = used ? row.before : 0;
      const [head, tail] = split?.(row, capacity - used - before) ?? [];
      if (!head || !tail || tail.text === undefined || row.text === undefined || tail.text.length >= row.text.length) {
        throw new Error("A block cannot fit on the selected paper.");
      }
      page.push({ ...head, before });
      nextPage();
      row = tail;
    }
    // Carry a deliberate inset to a manual section boundary, not ordinary template
    // gaps. Omit it if it would crowd a kept group off the page.
    const keepTopSpace = row.pageBreakBefore && row.explicitSpaceBefore && group + row.before <= capacity;
    const before = used || keepTopSpace ? row.before : 0;
    page.push({ ...row, before });
    used += before + row.height;
  }
  return pages;
}
