import { useEffect, useState } from "react";

/**
 * Developer diagnostics (not linked from the app): shows the screen size and the iOS safe-area
 * insets so layout problems on a specific device can be measured. Shows no personal data.
 */
function read() {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:fixed;visibility:hidden;padding-top:env(safe-area-inset-top);padding-right:env(safe-area-inset-right);padding-bottom:env(safe-area-inset-bottom);padding-left:env(safe-area-inset-left)";
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const inset = { top: cs.paddingTop, right: cs.paddingRight, bottom: cs.paddingBottom, left: cs.paddingLeft };
  probe.remove();
  return {
    inset,
    inner: `${innerWidth} × ${innerHeight}`,
    client: `${document.documentElement.clientWidth} × ${document.documentElement.clientHeight}`,
    visual: window.visualViewport ? `${Math.round(window.visualViewport.width)} × ${Math.round(window.visualViewport.height)}` : "-",
    screen: `${screen.width} × ${screen.height}`,
    dpr: devicePixelRatio,
    orientation: screen.orientation?.type ?? (matchMedia("(orientation: landscape)").matches ? "landscape" : "portrait"),
    standalone: matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true,
    ua: navigator.userAgent,
  };
}

export default function DiagPage() {
  const [d, setD] = useState(read);
  useEffect(() => {
    const on = () => setTimeout(() => setD(read()), 250);
    addEventListener("resize", on);
    addEventListener("orientationchange", on);
    return () => { removeEventListener("resize", on); removeEventListener("orientationchange", on); };
  }, []);
  const bar = "fixed bg-[#c0392b]/70";
  return (
    <div dir="ltr" className="min-h-dvh bg-[#fff8e6] p-6 font-mono text-sm text-ink">
      {/* red strips show the safe-area insets reported by the browser */}
      <div className={bar} style={{ top: 0, left: 0, right: 0, height: "env(safe-area-inset-top)" }} />
      <div className={bar} style={{ bottom: 0, left: 0, right: 0, height: "env(safe-area-inset-bottom)" }} />
      <div className={bar} style={{ top: 0, bottom: 0, left: 0, width: "env(safe-area-inset-left)" }} />
      <div className={bar} style={{ top: 0, bottom: 0, right: 0, width: "env(safe-area-inset-right)" }} />
      <div className="fixed inset-0 border-4 border-[#1f6f8b] pointer-events-none" />
      <h1 className="mb-3 text-lg font-bold">Mohaya screen check</h1>
      <table className="border-separate border-spacing-x-3">
        <tbody>
          {[
            ["safe-area top / right / bottom / left", `${d.inset.top} / ${d.inset.right} / ${d.inset.bottom} / ${d.inset.left}`],
            ["window", d.inner],
            ["page", d.client],
            ["visual viewport", d.visual],
            ["screen", d.screen],
            ["pixel ratio", String(d.dpr)],
            ["orientation", d.orientation],
            ["installed app", d.standalone ? "yes" : "no"],
          ].map(([k, v]) => (
            <tr key={k}><td className="py-1 text-muted">{k}</td><td className="py-1 font-bold">{v}</td></tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 max-w-xl break-words text-xs text-muted">{d.ua}</p>
    </div>
  );
}
