import { setupState } from "@murshid/core/onboarding";
import { redirect } from "next/navigation";
import { requirePage } from "@/lib/context";

/** Opens the furthest step reached. */
export default async function SetupIndex() {
  const { ctx } = await requirePage("setup:run", { tenantWide: true });
  const state = await setupState(ctx);
  redirect(`/setup/${state.frameworks.length ? state.reached : "frameworks"}`);
}
