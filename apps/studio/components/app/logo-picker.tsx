"use client";

import { ImagePlus } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";

/** Where a logo is shown from: one just chosen, or one already saved. */
export const logoSrc = (logo: string) => (logo.startsWith("data:") ? logo : `/api/logos/${logo}`);

/** Behind a logo that may be white, black or anything between. */
const CHEQUERS = "bg-[repeating-conic-gradient(#8a8f98_0_25%,#6b7079_0_50%)] bg-[length:14px_14px]";

export function LogoImage({ logo, name, className = "h-14 w-28" }: { logo: string; name: string; className?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-control border border-line p-1.5 ${CHEQUERS} ${className}`}>
      {/* A small file of their own, not one to optimise. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoSrc(logo)} alt={`${name || "Brand"} logo`} className="max-h-full max-w-full object-contain" />
    </span>
  );
}

const LONGEST = 1024;

/**
 * Any picture the browser can open, as a PNG with its empty edges cut off.
 *
 * Doing it here means an SVG works too, and a logo saved with wide margins does
 * not float away from the corner it is put in.
 */
async function toPng(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // An SVG without a size of its own reports none.
    const [w, h] = [img.naturalWidth || 512, img.naturalHeight || 512];
    const vector = file.type === "image/svg+xml";
    const scale = vector ? LONGEST / Math.max(w, h) : Math.min(1, LONGEST / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let [left, top, right, bottom] = [canvas.width, canvas.height, -1, -1];
    for (let y = 0; y < canvas.height; y++) {
      for (let x = 0; x < canvas.width; x++) {
        if (data[(y * canvas.width + x) * 4 + 3]! < 8) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
    }
    if (right < 0) throw new Error("That picture is empty.");
    const out = document.createElement("canvas");
    out.width = right - left + 1;
    out.height = bottom - top + 1;
    out.getContext("2d")!.drawImage(canvas, left, top, out.width, out.height, 0, 0, out.width, out.height);
    return out.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LogoPicker({ logo, name, onChange }: { logo?: string; name: string; onChange: (logo: string | undefined) => void }) {
  const input = React.useRef<HTMLInputElement>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      onChange(await toPng(file));
    } catch (err) {
      setError(err instanceof Error && err.message.startsWith("That picture") ? err.message : "That file could not be opened as a picture. Use a PNG, SVG, JPG or WebP.");
    }
  }

  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-medium text-fg">Logo</p>
      <div className="flex flex-wrap items-center gap-3">
        {logo && <LogoImage logo={logo} name={name} />}
        <Button type="button" variant="secondary" size="sm" onClick={() => input.current?.click()}>
          <ImagePlus />
          {logo ? "Change the logo" : "Add a logo"}
        </Button>
        {logo && (
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(undefined)}>Remove</Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/svg+xml,image/jpeg,image/webp"
        aria-label="Logo file"
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <p role={error ? "alert" : undefined} className={`text-[12px] leading-relaxed ${error ? "text-err" : "text-subtle"}`}>
        {error ?? "PNG or SVG with a see-through background looks best. Videos can use it in their scenes."}
      </p>
    </div>
  );
}
