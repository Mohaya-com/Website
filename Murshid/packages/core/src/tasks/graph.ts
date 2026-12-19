/**
 * Task dependency graph (finish-to-start). Pure: the service loads the edges, and the database
 * trigger app.task_dependency_no_cycle() re-checks under a lock.
 */

export interface Edge {
  /** The dependent task. */
  taskId: string;
  /** The task it waits for. */
  dependsOnId: string;
}

/** Whether adding taskId → dependsOnId would close a cycle. */
export function wouldCreateCycle(edges: readonly Edge[], taskId: string, dependsOnId: string): boolean {
  if (taskId === dependsOnId) return true;
  const next = new Map<string, string[]>();
  for (const e of edges) next.set(e.taskId, [...(next.get(e.taskId) ?? []), e.dependsOnId]);
  // Is taskId reachable from dependsOnId by following "depends on" edges?
  const seen = new Set<string>();
  const stack = [dependsOnId];
  while (stack.length) {
    const id = stack.pop()!;
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(next.get(id) ?? []));
  }
  return false;
}

export type PrerequisiteStatus = "done" | "cancelled" | "open";

/** A task may start when every prerequisite is done (a cancelled one no longer blocks). */
export function blockingPrerequisites<T extends { status: string }>(prerequisites: readonly T[]): T[] {
  return prerequisites.filter((p) => p.status !== "done" && p.status !== "cancelled");
}

/**
 * Orders tasks so that every task comes after the tasks it depends on (for the Gantt chart).
 * Ties keep the input order. Edges to tasks outside the list are ignored.
 */
export function topologicalOrder(ids: readonly string[], edges: readonly Edge[]): string[] {
  const inList = new Set(ids);
  const indegree = new Map(ids.map((id) => [id, 0]));
  const dependents = new Map<string, string[]>();
  for (const e of edges) {
    if (!inList.has(e.taskId) || !inList.has(e.dependsOnId)) continue;
    indegree.set(e.taskId, (indegree.get(e.taskId) ?? 0) + 1);
    dependents.set(e.dependsOnId, [...(dependents.get(e.dependsOnId) ?? []), e.taskId]);
  }
  const order: string[] = [];
  const ready = ids.filter((id) => indegree.get(id) === 0);
  const position = new Map(ids.map((id, i) => [id, i]));
  while (ready.length) {
    ready.sort((a, b) => position.get(a)! - position.get(b)!);
    const id = ready.shift()!;
    order.push(id);
    for (const d of dependents.get(id) ?? []) {
      const n = indegree.get(d)! - 1;
      indegree.set(d, n);
      if (n === 0) ready.push(d);
    }
  }
  // A cycle should be impossible (the database rejects it); keep any leftovers in input order.
  for (const id of ids) if (!order.includes(id)) order.push(id);
  return order;
}
