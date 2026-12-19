# 0008. AI providers behind one gateway; keys per deployment, a built-in mock by default

**Status:** accepted, Phase 2. Implements decisions D4 and D5.

## Context

The brief asks for Claude, an OpenAI-compatible option for banks that host their own model, and
a demo that runs without an API key. A bank must decide, knowingly, whether its data leaves
the deployment. Claude is a paid service; it is used only when the deployment has a key.

## Decision

- `packages/ai` defines `LLMProvider` and `EmbeddingProvider`. Providers: Anthropic
  (`claude-opus-5-5`, adaptive thinking, structured outputs validated with Zod, streaming), an
  OpenAI-compatible endpoint, and a deterministic mock. Embeddings: an OpenAI-compatible
  endpoint or a built-in hashed bag-of-words embedding (1024 dimensions, Arabic-aware stemming).
- Every model call goes through `core/ai` (`runAi`). It resolves the tenant's provider and
  model per feature, enforces the monthly quota, redacts personal data (emails, phone
  numbers, Saudi national ID and iqama numbers, IBANs, known names) before external calls,
  checks that cited chunk IDs were in the prompt, and writes an `ai_interaction` row (prompt
  version, model, tokens, latency, outcome, grounding, the human decision later). The table is
  append-only for the app role, except the decision columns.
- API keys are deployment configuration (`ANTHROPIC_API_KEY`, `OPENAI_COMPAT_*`,
  `EMBEDDINGS_*` in `.env`), never stored in the database or shown in the UI. A tenant chooses
  among the providers the deployment has configured.
- Choosing an external provider requires a Tenant Admin to acknowledge that data leaves the
  deployment. The acknowledgement is audited (`ai.external_acknowledged`) and is cleared when
  the tenant switches back to an internal provider.
- Anthropic requests enable the server-side refusal fallback
  (`server-side-fallback-2026-07-01`, `fallbacks: "default"`): if the model declines on safety
  grounds, the API retries on a fallback model in the same call. A refusal that survives the
  chain is logged with outcome `refused` and shown as such.
- The mock provider is the default for every tenant, and the seed's only provider. Its output
  is built from the prompt (criteria, retrieved chunks, answers), so it follows the same code
  paths as a real model, citations included. The AI settings page names it as the built-in
  demo provider.

## Consequences

- The whole product, demo and tests run offline and free. Answer quality with the mock is
  mechanical; it shows the workflow, not the advice a real model gives.
- Rotating a key is a deployment change, not an application one. A multi-tenant deployment
  where tenants bring their own keys would need a secrets store; not planned before Phase 6.
- Changing the embedding provider changes the vector space: documents must be uploaded again
  to be re-embedded. A re-index action is not built yet.
