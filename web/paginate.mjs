// Block dimensions are measured in unscaled CSS pixels. Never paginate from zoomed geometry.
export function paginate(rows, full, split, capacity = full) {
  const pages = [[]];
  let used = 0;
  const nextPage = () => {
    if (capacity !== full && !pages.at(-1).length) pages.push([]);
    capacity = full;
    if (pages.at(-1).length) pages.push([]);
    used = 0;
  };
  for (let index = 0; index < rows.length; index++) {
    let row = rows[index];
    if (
      capacity < full &&
      (capacity === 0 || (row.height > capacity && row.height <= full))
    )
      nextPage();
    // Keep a section heading with a role and its first bullet when possible.
    let group = row.height;
    for (let i = index; rows[i].keep && rows[i + 1]; i++) {
      const following = rows[i + 1];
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
      const [head, tail] = split(row, capacity - used - before);
      if (!head || !tail || tail.text.length >= row.text.length) {
        throw new Error("A block cannot fit on the selected paper.");
      }
      pages.at(-1).push({ ...head, before });
      nextPage();
      row = tail;
    }
    const before = used ? row.before : 0;
    pages.at(-1).push({ ...row, before });
    used += before + row.height;
  }
  return pages;
}
