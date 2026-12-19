"use server";
import {
  createGoal,
  deleteQuickWin,
  deleteRoadmapItem,
  generateRoadmap,
  submitRoadmap,
  updateQuickWin,
  updateRoadmapItem,
  withdrawRoadmap,
  type GoalInput,
  type QuickWinUpdate,
  type RoadmapItemUpdate,
} from "@murshid/core/planning";
import { generateTasksFromRoadmap, type GenerationResult } from "@murshid/core/tasks";
import { runAction, type ActionResult } from "@/lib/action";

const PATHS = ["/roadmaps", "/roadmaps/[id]", "/approvals"];

export async function createGoalAction(input: GoalInput): Promise<ActionResult<string>> {
  return runAction((ctx) => createGoal(ctx, input), PATHS);
}

export async function generateRoadmapAction(goalId: string, startDate: string | null): Promise<ActionResult<string>> {
  return runAction((ctx) => generateRoadmap(ctx, goalId, startDate ? { startDate } : {}), PATHS);
}

export async function updateRoadmapItemAction(itemId: string, input: RoadmapItemUpdate): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await updateRoadmapItem(ctx, itemId, input);
    return null;
  }, PATHS);
}

export async function deleteRoadmapItemAction(itemId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await deleteRoadmapItem(ctx, itemId);
    return null;
  }, PATHS);
}

export async function updateQuickWinAction(quickWinId: string, input: QuickWinUpdate): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await updateQuickWin(ctx, quickWinId, input);
    return null;
  }, PATHS);
}

export async function deleteQuickWinAction(quickWinId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await deleteQuickWin(ctx, quickWinId);
    return null;
  }, PATHS);
}

export async function submitRoadmapAction(roadmapId: string): Promise<ActionResult<string>> {
  return runAction((ctx) => submitRoadmap(ctx, roadmapId), PATHS);
}

export async function withdrawRoadmapAction(roadmapId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await withdrawRoadmap(ctx, roadmapId);
    return null;
  }, PATHS);
}

export async function generateTasksAction(roadmapId: string): Promise<ActionResult<GenerationResult>> {
  return runAction((ctx) => generateTasksFromRoadmap(ctx, roadmapId), [...PATHS, "/tasks"]);
}
