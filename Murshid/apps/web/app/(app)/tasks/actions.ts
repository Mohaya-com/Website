"use server";
import { decideAssignment, type DecisionResult } from "@murshid/core/assignment";
import { acknowledgeEscalation } from "@murshid/core/reminders";
import {
  addComment,
  claimTask,
  createTask,
  taskHelp,
  transitionTask,
  type TaskCreateInput,
  type TaskHelpResult,
} from "@murshid/core/tasks";
import type { TaskStatus } from "@murshid/shared";
import { runAction, type ActionResult } from "@/lib/action";

const PATHS = ["/tasks", "/tasks/[id]", "/my-work", "/dashboard", "/team"];

export async function moveTaskAction(taskId: string, to: TaskStatus, reason?: string): Promise<ActionResult<TaskStatus>> {
  return runAction((ctx) => transitionTask(ctx, taskId, { to, ...(reason?.trim() ? { reason } : {}) }), PATHS);
}

export async function claimTaskAction(taskId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await claimTask(ctx, taskId);
    return null;
  }, PATHS);
}

export async function addCommentAction(taskId: string, body: string, mentions: string[]): Promise<ActionResult<string>> {
  return runAction((ctx) => addComment(ctx, taskId, { body, mentions }), ["/tasks/[id]"]);
}

export async function decideAssignmentAction(
  taskId: string,
  kind: "executor" | "reviewer",
  chosenId: string,
  reason?: string,
): Promise<ActionResult<DecisionResult>> {
  return runAction((ctx) => decideAssignment(ctx, taskId, { kind, chosenId, ...(reason?.trim() ? { reason } : {}) }), PATHS);
}

export async function acknowledgeEscalationAction(escalationId: string): Promise<ActionResult> {
  return runAction(async (ctx) => {
    await acknowledgeEscalation(ctx, escalationId);
    return null;
  }, ["/tasks/[id]"]);
}

export async function taskHelpAction(taskId: string, question: string): Promise<ActionResult<TaskHelpResult>> {
  return runAction((ctx) => taskHelp(ctx, taskId, question));
}

export async function createTaskAction(input: TaskCreateInput): Promise<ActionResult<string>> {
  return runAction((ctx) => createTask(ctx, input), PATHS);
}
