// Only bounded inline, baseline JPEGs. Never fetch assets or retain EXIF/ICC/COM.
export function cleanPortrait(photo: string) {
  if (photo.length > 90000 || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/u.test(photo)) return;
  let raw: Uint8Array;
  try { raw = Uint8Array.from(atob(photo.slice(23)), c => c.charCodeAt(0)); } catch { return; }
  const chunks = [raw.subarray(0, 2)];
  let w = 0, h = 0, components = 0;
  const finish = () => {
    const bytes = new Uint8Array(chunks.reduce((n, c) => n+c.length, 0));
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    return { bytes, width: w, height: h };
  };
  const u16 = (i: number) => (raw[i] << 8) | raw[i+1];
  for (let i = 2; i+4 <= raw.length;) {
    if (raw[i] !== 255) return;
    const marker = raw[i+1], size = u16(i+2), end = i+2+size;
    if (size < 2 || end > raw.length) return;
    if (marker === 0xc0) {
      if (w || size < 11 || raw[i+4] !== 8) return;
      h = u16(i+5); w = u16(i+7); components = raw[i+9];
      if (!w || !h || w > 512 || h > 512 || ![1,3].includes(components) || size !== 8+3*components) return;
    }
    if (marker === 0xda) {
      if (!w || raw[i+4] !== components || size !== 6+2*components) return;
      // Only stuffed data, restart markers and exactly one terminal EOI.
      for (let j=end; j+1<raw.length; j++) {
        if (raw[j] !== 255) continue;
        const next=raw[++j];
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) continue;
        if (next !== 0xd9 || j !== raw.length-1 || j === end+1) return;
        chunks.push(raw.subarray(i));
        return finish();
      }
      return;
    }
    if ([0xc0,0xc4,0xdb,0xdd].includes(marker)) chunks.push(raw.subarray(i,end));
    else if (!(marker===0xfe || (marker>=0xe0 && marker<=0xef))) return;
    i=end;
  }
}
