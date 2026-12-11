import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { cn } from "@/lib/utils";

/** Renders a QR code for an opaque pass link. Never pass personal data here. */
export function QrCode({ value, label, className }: { value: string; label: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(value, { errorCorrectionLevel: "M", margin: 1, width: 512, color: { dark: "#102f29", light: "#fffdf8" } })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(null));
    return () => { alive = false; };
  }, [value]);
  return (
    <div className={cn("aspect-square w-full max-w-64 rounded-md bg-[#fffdf8] p-3", className)}>
      {src ? <img src={src} alt={label} className="size-full [image-rendering:pixelated]" /> : <div role="status" aria-label={label} className="size-full animate-pulse rounded-sm bg-mist" />}
    </div>
  );
}
