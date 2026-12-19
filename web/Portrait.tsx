import { Alert, AlertDescription, Button, Input } from "@unownone/destiny";
import { useLayoutEffect, useRef, useState } from "react";
import { layouts } from "../packages/templates/index.ts";
import type { ResumeDraft } from "../packages/domain/types.ts";

type PortraitProps = {
  draft: Pick<ResumeDraft, "design" | "photo">;
  change: (photo: string | null) => void;
};

async function crop(file: File): Promise<string> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw Error("Choose a JPG, PNG or WebP up to 8 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Photo editing is unavailable in this browser.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 256, 256);
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    return canvas.toDataURL("image/jpeg", 0.82);
  } finally {
    bitmap.close();
  }
}
export default function Portrait({ draft, change }: PortraitProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mounted = useRef(false);
  const applyPhoto = useRef(change);
  useLayoutEffect(() => { applyPhoto.current = change; }, [change]);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const visible = draft.design.layout && layouts[draft.design.layout]?.photo;
  return (
    <div className="stack">
      {draft.photo && (
        <div className="row between">
          <img
            width="44"
            height="44"
            style={{ borderRadius: "50%" }}
            alt="Resume portrait"
            src={draft.photo}
          />
          <Button
            variant="link"
            className="link"
            type="button"
            disabled={busy}
            onClick={() => change(null)}
          >
            Remove portrait
          </Button>
        </div>
      )}
      <small>
        {visible
          ? "The portrait appears in this layout when you preview or publish this version."
          : "Choose a photo layout in Design to show the portrait."}{" "}
        Images are cropped to a square on your device.
      </small>
      <Input
        type="file"
        aria-label="Upload portrait"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy}
        onChange={async (e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (!file) return;
          setBusy(true);
          setError("");
          try {
            const photo = await crop(file);
            if (mounted.current) applyPhoto.current(photo);
          } catch {
            if (mounted.current) setError("Choose a readable JPG, PNG or WebP up to 8 MB.");
          } finally {
            if (mounted.current) setBusy(false);
          }
        }}
      />
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
    </div>
  );
}
