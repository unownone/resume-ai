# Pinned first-party static resume faces

Noto Sans (v42) and Space Grotesk (v22) are full fixed-weight Google Fonts face downloads, with their official SIL Open Font License files next to them. Exact HTTPS source URLs and SHA-256 of the original TrueType bytes and shipped WOFF bytes are in `packages/fonts/pinned.json`. Pinning removes runtime dependency on the Google CSS and font hosts for these two families without substituting different outlines.

Packaging only: fontTools 4.61.1 wrapped each original TrueType SFNT into WOFF v1 without glyph subsetting or changing family names. All decoded directory/table bytes were compared with the upstream originals; only the recalculated SFNT header checksum field was ignored. Why WOFF: browser and the existing PDF renderer can both load it; the compressed full set is about 5 MiB (not requested until used). Neither family gains extra styles: Space Grotesk has no actual italic face.
