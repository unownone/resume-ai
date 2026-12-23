#!/usr/bin/env bash
set -euo pipefail
work="$(mktemp -d)"
export DOCX_OUTPUT="$work/fixture.docx"
node --input-type=module <<'JS'
import {writeFileSync} from "node:fs";
import {encodeResumeDocx} from "./packages/word/export.ts";
const draft={design:{paper:"A4"},photo:"data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4QAXRXhpZgAAUFJJVkFURS1GSVhUVVJF/9sAQwAIBgYHBgUIBwcHCQkICgwUDQwLCwwZEhMPFB0aHx4dGhwcICQuJyAiLCMcHCg3KSwwMTQ0NB8nOT04MjwuMzQy/9sAQwEJCQkMCwwYDQ0YMiEcITIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIy/8AAEQgAIAAYAwEiAAIRAQMRAf/EAB8AAAEFAQEBAQEBAAAAAAAAAAABAgMEBQYHCAkKC//EALUQAAIBAwMCBAMFBQQEAAABfQECAwAEEQUSITFBBhNRYQcicRQygZGhCCNCscEVUtHwJDNicoIJChYXGBkaJSYnKCkqNDU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6g4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2drh4uPk5ebn6Onq8fLz9PX29/j5+v/EAB8BAAMBAQEBAQEBAQEAAAAAAAABAgMEBQYHCAkKC//EALURAAIBAgQEAwQHBQQEAAECdwABAgMRBAUhMQYSQVEHYXETIjKBCBRCkaGxwQkjM1LwFWJy0QoWJDThJfEXGBkaJicoKSo1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoKDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uLj5OXm5+jp6vLz9PX29/j5+v/aAAwDAQACEQMRAD8A46iiitD50KKKKACiiigAooooA//Z",children:[
  {id:"name",type:"header",text:"Alex Synthetic"},
  {id:"eng",type:"role",text:"Engineer",dates:"2024–2026"},
  {id:"work",type:"list",text:"",listStyle:{marker:"decimal"},children:[
    {id:"first",type:"bullet",text:"First fixture link",richText:[{text:"First fixture link",href:"https://example.org/story"}]},
    {id:"second",type:"bullet",text:"Second fictional item"}
  ]},
  {id:"edu",type:"section",text:"Education",pageBreakBefore:true}
]};
writeFileSync(process.env.DOCX_OUTPUT,encodeResumeDocx(draft).bytes);
JS
python - "$DOCX_OUTPUT" <<'PY'
import sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as archive:
    assert archive.testzip() is None
    for name in archive.namelist():
        if name.endswith(('xml', 'rels')):
            ET.fromstring(archive.read(name))
    image=archive.read('word/media/portrait.jpg')
    assert image.startswith(b'\xff\xd8\xff') and b'PRIVATE-FIXTURE' not in image
    assert b'https://example.org/story' in archive.read('word/_rels/document.xml.rels')
PY
"${LO_BIN:-libreoffice}" -env:UserInstallation="file://$work/lo" --headless --convert-to pdf --outdir "$work" "$DOCX_OUTPUT"
test -s "$work/fixture.pdf"
test "$(pdfinfo "$work/fixture.pdf" | awk '/^Pages:/ {print $2}')" = 2
pdfimages -list "$work/fixture.pdf" | grep -E 'image[[:space:]]+24[[:space:]]+32'
pdftotext "$work/fixture.pdf" "$work/fixture.txt"
grep -F 'Alex Synthetic' "$work/fixture.txt"
grep -F 'First fixture link' "$work/fixture.txt"
grep -F 'Second fictional item' "$work/fixture.txt"
grep -F 'Education' "$work/fixture.txt"
