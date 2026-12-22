// Portable TeX embeds only selected, size-limited, baseline JPEGs. Retain
// coding tables and scan data, not EXIF, XMP, ICC, comments or trailing bytes.
const prefix = "data:image/jpeg;base64,";
export const portablePortraitPath = "assets/portrait.jpg";

export function portableJpeg(data: string): Uint8Array<ArrayBuffer> {
  const invalid = () => new Error("Portable LaTeX requires a valid baseline JPEG portrait; re-encode the image or omit it.");
  if (!data.startsWith(prefix) || data.length > 90_000) throw invalid();
  const encoded = data.slice(prefix.length);
  let raw: string;
  try {
    raw = atob(encoded);
  } catch {
    throw invalid();
  }
  if (btoa(raw) !== encoded) throw invalid();
  const input = Uint8Array.from(raw, (x) => x.charCodeAt(0));
  if (input[0] !== 0xff || input[1] !== 0xd8) throw invalid();
  const output = new Uint8Array(input.length);
  output.set(input.subarray(0, 2));
  let written = 2;
  let i = 2;
  let components = 0;
  const ids = new Set<number>();
  const push = (from: number, to: number) => {
    output.set(input.subarray(from, to), written);
    written += to - from;
  };
  const u16 = (offset: number) => input[offset] * 256 + input[offset + 1];
  while (i < input.length) {
    const start = i;
    if (input[i++] !== 0xff) throw invalid();
    const marker = input[i++];
    if (i + 2 > input.length) throw invalid();
    const len = u16(i);
    if (len < 2 || i + len > input.length) throw invalid();
    const stop = i + len;
    if (marker >= 0xe0 && marker <= 0xef || marker === 0xfe) {
      i = stop; // Drop app and comment metadata unconditionally.
      continue;
    }
    if (marker === 0xc0) {
      if (components || len < 8 || input[i + 2] !== 8) throw invalid();
      const height = u16(i + 3), width = u16(i + 5);
      components = input[i + 7];
      if (!width || !height || width * height > 4_000_000 ||
          components !== 1 && components !== 3 || len !== 8 + 3 * components) throw invalid();
      for (let j = i + 8; j < stop; j += 3) ids.add(input[j]);
      if (ids.size !== components) throw invalid();
    } else if (marker === 0xda) {
      if (!components || len !== 6 + 2 * components || input[i + 2] !== components ||
          input[stop - 3] !== 0 || input[stop - 2] !== 63 || input[stop - 1] !== 0) throw invalid();
      const scanIds = new Set<number>();
      for (let j = i + 3; j < stop - 3; j += 2) scanIds.add(input[j]);
      if (scanIds.size !== ids.size || [...scanIds].some((id) => !ids.has(id))) throw invalid();
      for (let j = stop; j + 1 < input.length; j += 1) {
        if (input[j] !== 0xff) continue;
        let cursor = j + 1;
        while (input[cursor] === 0xff) cursor += 1;
        const control = input[cursor];
        if (control === 0 || control >= 0xd0 && control <= 0xd7) { j = cursor; continue; }
        if (control === 0xd9 && j > stop && cursor === input.length - 1) {
          push(start, input.length);
          return output.slice(0, written);
        }
        throw invalid();
      }
      throw invalid();
    } else if (marker !== 0xdb && marker !== 0xc4 && marker !== 0xdd) {
      throw invalid();
    }
    push(start, stop);
    i = stop;
  }
  throw invalid();
}
