# 0009. Hybrid retrieval in PostgreSQL, with search indexes kept in SQL

**Status:** accepted, Phase 2.

## Context

The advisor and the assessment wizard need passages from the bank's own sources, in Arabic and
English, with citations a reviewer can check. Arabic spelling varies (hamza forms, taa marbuta,
diacritics), and a hashed embedding alone misses exact control codes such as `3.3.8`.

## Decision

- Documents are parsed (PDF with `unpdf`, DOCX with `mammoth`, HTML with `node-html-parser`,
  Markdown and text), split on headings into chunks of at most about 700 estimated tokens
  (keeping the heading path and page), and tagged with control keys by rule (explicit codes)
  and by the AI. AI tags stay `suggested` until an admin confirms them.
- Each chunk stores normalized `search_text`, a `tsvector` kept in step by a trigger, and an
  embedding (`vector(1024)`). Retrieval runs three searches: full-text, trigram similarity and
  vector cosine. Their ranked lists are merged with reciprocal rank fusion (k = 60), and chunks
  tagged with the control being asked about are added as a fourth list. A chunk counts as
  relevant only with some semantic similarity (a shared common word is not enough); when none
  is relevant, the answer is labelled "General guidance, not from the knowledge base".
- The GIN, trigram and HNSW indexes are written in the migration SQL, not in `schema.prisma`.
  Prisma cannot express them; the migration drift check ignores the names listed in
  `SQL_ONLY_INDEXES`, and a test checks that each of them exists.
- The licence gate is applied at retrieval: chunks from `summary_only` sources reach the model
  and the reader only as their summary.

## Consequences

- No extra search service to run or license; one database to back up.
- `prisma migrate dev` would try to drop indexes it cannot see. New search indexes go in
  hand-written SQL migrations and their names in `SQL_ONLY_INDEXES`.
- Retrieval quality with the hashed embedding is modest; a real embedding endpoint improves
  it without code changes (upload the documents again after switching).
- Uploaded original files are not kept in Phase 2, only their text. Ingesting a web page by
  URL is deferred; an HTML file can be uploaded.
