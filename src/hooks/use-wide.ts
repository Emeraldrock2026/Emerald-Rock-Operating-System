import { useEffect, useState } from "react";

/** Whether the window is at least `px` wide; null until the browser has been asked, so nothing is drawn for the wrong size. */
export function useWide(px = 1024): boolean | null {
  const [wide, setWide] = useState<boolean | null>(null);
  useEffect(() => {
    const q = window.matchMedia(`(min-width: ${px}px)`);
    const on = () => setWide(q.matches);
    on();
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, [px]);
  return wide;
}
