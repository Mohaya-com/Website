# 0010. Advisor conversations are private to their author, enforced by the database

**Status:** accepted, Phase 2.

## Context

People ask an advisor things they would not ask in a meeting. If a Tenant Admin could read
every conversation, people would stop asking. The audit log must still show that the advisor
was used, and AI usage must still be measurable.

## Decision

- `advisor_conversation` and `advisor_message` carry, besides `tenant_isolation`, a
  RESTRICTIVE policy that admits rows only when the conversation belongs to the membership of
  the user in the context. No permission (Tenant Admin included) bypasses it. System jobs, which
  run without a user, still see the rows, for retention.
- Conversations and messages are not row-audited. Each model call is recorded in
  `ai_interaction` (feature, model, tokens, outcome, grounding, a hash of the input and the
  model's output). The AI usage page shows only that metadata, never the input or the output.

## Consequences

- A Tenant Admin can see how much the advisor is used, and with what grounding, but not what
  was asked. A legal hold or investigation needs the database owner role, outside the app.
- The advisor's answers are kept in `ai_interaction.output`, which the restrictive policy does
  not cover. No page reads it today; if one is added (an AI output review, Phase 5), advisor
  rows must stay out of it, or the answers must stop being stored.
- Sharing a conversation with a colleague is not possible yet; it would need an explicit,
  audited share record that the policy reads.
