/**
 * Versioned prompts (docs/ARCHITECTURE.md §10). Each module holds the system text, how the
 * request is built, the output schema and the mock provider's deterministic answer. Every
 * AiInteraction records the prompt id and version that produced it.
 */
export * from "./types";
export * from "./advisor";
export * from "./assessment";
export * from "./roadmap";
export * from "./knowledge";
export * from "./evidence";
export * from "./studio";
export * from "./setup";
