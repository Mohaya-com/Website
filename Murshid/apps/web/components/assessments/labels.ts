export const ASSESSMENT_STATUS_VARIANT = {
  draft: "muted",
  in_progress: "default",
  in_review: "warning",
  completed: "success",
} as const;

export const CONTROL_STATUS_VARIANT = {
  open: "muted",
  suggested: "warning",
  confirmed: "success",
} as const;

/** File types the knowledge ingester parses (see core/knowledge/parse.ts). */
export const UPLOAD_ACCEPT =
  ".pdf,.docx,.html,.htm,.txt,.md,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/html,text/plain,text/markdown";
