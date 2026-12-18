"use client";
import { Direction } from "radix-ui";
import type { ReactNode } from "react";

/** Tells Radix primitives (menus, dialogs) which way the page reads. */
export function DirectionProvider({ dir, children }: { dir: "rtl" | "ltr"; children: ReactNode }) {
  return <Direction.Provider dir={dir}>{children}</Direction.Provider>;
}
