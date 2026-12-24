"""Test-only reviewed historical selection, from independently hash-pinned references.

Never infer a version from a case ID, filename, or mere family name. No
extracted font bytes are saved or used for rendering.
"""
import hashlib
import json
import re
import struct
from pathlib import Path

import fitz


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def version_metadata(data):
    # Read only original Windows English version and head revision scalars.
    if len(data) < 12 or len(data) > 8_000_000 or data[:4] != b'\x00\x01\x00\x00':
        return None
    try:
        count = struct.unpack_from('>H', data, 4)[0]
        if not 1 <= count <= 64 or 12 + count * 16 > len(data):
            return None
        tables = {}
        for i in range(count):
            tag, _, offset, length = struct.unpack_from('>4sIII', data, 12+i*16)
            if tag in tables or offset + length > len(data):
                return None
            tables[tag] = data[offset:offset+length]
        head, name = tables[b'head'], tables[b'name']
        fmt, count, offset = struct.unpack_from('>HHH', name)
        if fmt != 0 or count > 256 or 6+12*count > offset or offset > len(name):
            return None
        versions = set()
        for i in range(count):
            platform, encoding, language, field, length, start = struct.unpack_from('>HHHHHH', name, 6+i*12)
            if (platform, encoding, language, field) not in {(3, 1, 1033, 5), (3, 10, 1033, 5)}:
                continue
            if not length or length > 1024 or offset+start+length > len(name):
                return None
            versions.add(name[offset+start:offset+start+length].decode('utf-16be'))
        if len(versions) != 1:
            return None
        return struct.unpack_from('>I', head, 4)[0], versions.pop()
    except (KeyError, struct.error, UnicodeError):
        return None


def select_version(resources, records, provenance):
    """All relevant resources must agree with full original hash provenance."""
    candidates = {f['postScript']: [] for f in records}
    for face in records:
        candidates[face['postScript']].append(face)
    accepted = []
    for name, metadata in resources:
        possible = candidates.get(re.sub(r'^[A-Z]{6}\+', '', name))
        if possible is None:
            continue
        matches = [f for f in possible if f['kind'] == 'historical'
                   and metadata == (f['headRevisionFixed'], f['nameVersion'])
                   and re.search(r'(?<![a-f0-9])'+f['sha256']+r'(?![a-f0-9])', provenance)]
        if len(matches) != 1:
            return None
        accepted.append(matches[0])
    if not accepted or len({f['versionId'] for f in accepted}) != 1:
        return None
    face = accepted[0]
    return dict(family=f"{face['fontFamily']} ({face['version']})", versionId=face['versionId'],
                faces=[dict(postScript=f['postScript'], headRevisionFixed=f['headRevisionFixed'], originalSha256=f['sha256'])
                       for f in sorted({f['postScript']:f for f in accepted}.values(), key=lambda f:f['postScript'])])


def historical_review(reference, reference_sha256, root, descriptor, registry):
    if not descriptor:
        return None
    proof = (root / descriptor['path']).resolve()
    if not proof.is_relative_to(root) or not proof.is_file() or digest(proof) != descriptor['sha256']:
        raise ValueError('Pinned font provenance missing or changed')
    if digest(reference) != reference_sha256:
        raise ValueError('Pinned source reference changed')
    records = json.loads(registry.read_text())['records']
    resources = []
    xrefs = set()
    with fitz.open(reference) as doc:
        for page in doc:
            for font in page.get_fonts(full=True):
                xref, _, _, base, *_ = font
                if xref in xrefs:
                    continue
                xrefs.add(xref)
                if len(xrefs) > 128:
                    return None
                if re.sub(r'^[A-Z]{6}\+', '', base) not in {f['postScript'] for f in records}:
                    continue
                _, extension, _, data = doc.extract_font(xref)
                resources.append((base, version_metadata(data) if extension == 'ttf' else None))
    selected = select_version(resources, records, proof.read_text())
    return {**selected, 'reference_sha256': reference_sha256, 'provenance_sha256': descriptor['sha256']} if selected else None
