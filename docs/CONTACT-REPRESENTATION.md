# Writer representation — December 10, 2026

## Behavior

Writer contact pages have a Representation card with separate agent and manager lists. Link existing contacts (search by name, company, email), create and link a new representative, or unlink a particular relationship. Multiple agents/managers are supported. Details can describe territory, medium, scope, and dated evidence. A representative's name links to their contact page; company and email are displayed. Agent and manager pages show the combined writer roster.

The new-contact form still accepts existing or nested new representatives. Nested representatives and the writer now save atomically. The edit-contact form retains optional primary-agent/manager fields and links to the card for complete representation management. Errors explain invalid roles and duplicate contacts rather than silently creating duplicates.

## Data and compatibility

- Existing `Contact.agentId` / `managerId` remain optional primary contacts. No primary is inferred when multiple representatives are added.
- `ContactRepresentation` adds writerId, representativeId, role (`AGENT` or `MANAGER`), optional notes, and createdAt. Unique writer/representative/role, cascade foreign keys, role and not-self checks.
- The contact page and inverse roster render the deduplicated union. Legacy primary rows do not need to be backfilled.
- A notes-bearing row may also describe an existing primary. Unlink removes the row and the matching primary field together. Primary edits remove any extra copy of the old primary; unrelated additional reps remain. Shared service applies to web and MCP contact updates/intake links.
- Unchanged legacy role mismatches survive unrelated edits. New links require the matching contact type; type changes are blocked while linked writers/representatives would become invalid.
- New contacts are checked case-insensitively by name or email; possible duplicates return 409 for review, never silently merged. Company names are reused exactly/case-insensitively, otherwise created and linked as real company records.
- All related creation/link writes run in serializable transactions. Concurrent conflicts return 409 with a retry message. Failure rolls back representatives and companies, avoiding orphan records.

## API

Authenticated `POST /api/contacts/:id/representation`:

- Link: `{ "action": "link", "role": "AGENT", "representativeId": "...", "notes": "Canadian television; confirmed February 2026" }`.
- Create/link: replace representativeId with `newRepresentative: { name, email?, phone?, company?, companyId? }`.
- Unlink: `{ "action": "unlink", "role": "MANAGER", "representativeId": "..." }`.
- Omitted notes preserve existing notes; explicit null/empty notes clear them. Notes limited to 2,000 characters. Linking an existing pair is idempotent.
- Web and MCP detail GET include `additionalRepresentatives` and their linked contact/company; MCP also includes additional writer clients.

## Rollout

Migration: `prisma/migrations/202612101330_contact_representation/migration.sql`.

Back up production DB, apply the additive migration before serving the new application, regenerate Prisma client as part of build. The prior version tolerates the unused table, so deploy failure can roll back code without dropping data. Do not drop the table after evidence backfill. No data backfill or live deployment was performed by Dev.

## Verification

- TypeScript `npx tsc --noEmit` (required separately: Next build skips type validation).
- Scoped ESLint for changed TS/TSX.
- `npm test`, including executable mocked API tests for auth, multi-rep links, dedupe, role/self errors, unlink, atomic failure rollback, and unchanged legacy-role edits.
- Optional real DB test: `scripts/test-contact-representation-db.cjs`, guarded to a disposable localhost database named `representation_qa`; uses REPRESENTATION_TEST_DATABASE_URL. Applied baseline schema then additive migration to a fresh local PostgreSQL 16 instance. Verified actual rollback, concurrency duplicate conflict, notes, primary unlink, company reuse, SQL role/self checks, and cascades.
- Actual RepresentationCard component in an isolated Next fixture with synthetic HTTP fixtures: 1440/390/320 screenshots, no horizontal overflow, linking while preserving primary, creating manager, duplicate error, notes, unlink, load-error/retry, cancel, no browser runtime errors. Uses native selects, no custom dropdown z-index layer. This initial pass is component interaction QA. A follow-up against the actual production build and disposable PostgreSQL verified authenticated writer detail at 1440/390/320, exactly one Representation card, no main-container horizontal overflow, actual persisted link/create/unlink/notes, manager reverse roster, retained primary link, and Edit Contact integration with no browser runtime errors. No live production CRM was used.
- Screenshot evidence: workspace `audits/crm-representation-40991/`.

Screenshot note: the initial isolated `form-390.png` had a viewport-capture stitching artifact and is excluded from proof. Actual built-CRM screenshots (`full-crm-*.png`, `full-crm-form-390.png`) use fresh browser contexts and show one mounted card.
