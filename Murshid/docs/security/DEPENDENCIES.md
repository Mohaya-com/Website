# Dependencies: audit, licences and SBOM

Reviewed 2026-12-20, against `pnpm-lock.yaml` at the Phase 6 commit. Run the review again before
each release, and whenever the lockfile changes.

## Software bill of materials

`pnpm sbom` writes `artifacts/sbom.cdx.json`: CycloneDX 1.5, with every production dependency
as installed (657 components today). Each component has its version, purl, licence and the
SHA-512 integrity hash from the lockfile. `pnpm sbom --dev` adds the build and test tools. Produce
it in the release pipeline, after `pnpm install --frozen-lockfile`, and publish it with the
release. A bank's vulnerability scanner (Dependency-Track, Grype, Trivy and others) reads it
directly.

## `pnpm audit`

Before: 2 high, 2 moderate. After: 1 moderate, accepted below.

| Advisory | Package (path) | Severity | Status |
| --- | --- | --- | --- |
| GHSA-7589-6fvf-x4pw (ReDoS in `Schema.TemplateLiteral`) | effect 3.20.0 (prisma › @prisma/config) | High | **Fixed**: override to 3.22.6, the same major. Used only by the Prisma CLI to load its config |
| GHSA-2756-j7rr-9464 (Zip Slip in `Extract`) | unzipper 0.10.14 (exceljs) | High | **Fixed**: override to 0.12.5. Murshid never extracts archives to disk; exceljs uses unzipper only in its streaming reader, which Murshid doesn't call |
| GHSA-w5hq-g745-h8pq (bounds check in v3/v5/v6 with `buf`) | uuid 8.3.2 (exceljs) | Moderate | **Fixed**: override to 11.x; exceljs calls only `v4()` |
| GHSA-c6wh-w8c3-cv3g (absolute `ignore` pattern bypassed) | glob 7.2.3 (exceljs › archiver › archiver-utils) | Moderate | **Accepted, not reachable**: glob is used only by `archiver.glob()` and `directory()`, which exceljs never calls. Its patched line (14.x) changes the API that archiver-utils 2 relies on. Revisit when exceljs moves to archiver 7 |

The overrides live in `pnpm-workspace.yaml`, each with its reason. The XLSX export and import
tests (`report.test.ts`, `reporting.int.test.ts`, `audit.int.test.ts`, `integrations.test.ts`)
pass with them.

GitHub's Dependabot alerts for this repository also cover the separate website at the repository
root; this review covers `Murshid/` only.

## Licences

Every production dependency is open source and free of charge; Murshid adds no paid service. The
SBOM script lists licences outside the usual permissive set (MIT, ISC, Apache-2.0, BSD,
0BSD, Unlicense, BlueOak, CC0, PSF) for review:

| Licence | Packages | Assessment |
| --- | --- | --- |
| LGPL-3.0-or-later | `@img/sharp-libvips-*` (image processing used by Next.js) | Dynamically linked native library, unmodified; LGPL obligations met by shipping it as the separate published package |
| MPL-2.0 | `lightningcss` (CSS build) | File-level copyleft; used unmodified at build time |
| EPL-2.0 | `elkjs` (pulled in by Prisma Studio, part of the Prisma CLI) | Used unmodified, never served to users; EPL obligations apply only to modifications |
| OFL-1.1 | Fonts: IBM Plex Sans and Plex Sans Arabic, Amiri, Cormorant Garamond, Readex Pro, Bricolage Grotesque, Martian Mono (`@fontsource*`, self-hosted) | Fonts may be bundled and used; not sold on their own |
| CC-BY-4.0 | `caniuse-lite` (browser data at build time) | Attribution is kept in the package |
| (MIT OR GPL-3.0-or-later) | `jszip` | Used under MIT |
| Apache-2.0 AND MIT, MIT AND ISC, MIT AND Zlib | `@swc/core-*`, `@visx/vendor`, `pako` | Permissive licences combined |
| BSD (unversioned) | `duck` (via mammoth, the Word text extractor) | Treated as BSD-3-Clause |

This is an engineering review, not legal advice. The bank's legal or open-source office should
confirm it before distribution.
