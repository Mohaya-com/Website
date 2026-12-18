import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { pageContext } from "@/lib/context";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const page = await pageContext();
  return <AppShell page={page}>{children}</AppShell>;
}
