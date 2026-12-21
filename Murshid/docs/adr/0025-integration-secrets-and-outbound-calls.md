# 0025. Integration secrets are sealed with a deployment key ring, and every outbound call goes through one policy

**Status:** accepted, Phase 6.

## Context

Phase 6 connects Murshid to a bank's other tools: ServiceNow and Jira Service Management (import
of incidents), Microsoft Teams (notifications) and Outlook (task due dates and CAB meetings, via
Microsoft Graph). A Tenant Admin types each tool's address and credentials. Two risks follow:

- **Stored credentials.** Passwords, API tokens, client secrets and webhook URLs sit in the
  database. A database dump or a backup must not hand them over, and one tenant's secret must not
  be usable in another tenant's row.
- **Server-side request forgery.** The server calls whatever address the admin typed. Without a
  policy, an admin (or anyone who takes over an admin's session) could point a "ServiceNow
  instance" at the cloud metadata service, an internal admin console or the database host.

## Decision

**Envelope encryption with a key ring.**

- Each secret gets its own random 256-bit data key. The secret is encrypted with AES-256-GCM, with
  additional authenticated data naming the tenant and the connection
  (`integration:<tenant>:<connection>`). A ciphertext copied to another row or tenant fails to open.
- The data key is wrapped by a key-encryption key from `SECRETS_KEYRING`, held in the
  deployment's secret store, never in the database. The envelope records the id of the key that
  wrapped it.
- The ring holds several keys at once, and `SECRETS_ACTIVE_KEY` names the one used for new
  secrets. Rotation adds a key, makes it active, and re-wraps the data keys with
  `pnpm secrets:rotate`: the secrets themselves are never decrypted in bulk
  (`docs/ops/KEY-ROTATION.md`).
- A production build refuses the development key. A secret is write-only in the UI: it can be
  replaced, never read back.

**One outbound policy** (`packages/integrations/src/http.ts`) for every integration call:

- HTTPS only. Plain HTTP only when the deployment allows it, and then only to loopback, for the
  local mocks.
- No private, loopback, link-local or other non-public address unless its host is in
  `INTEGRATIONS_ALLOWED_HOSTS` (an on-premises Jira, say). The address is checked when the
  connection opens, not only when the URL is saved, so a DNS answer that changes after the check
  can't get round it.
- No redirects, which could carry credentials to another host. A timeout, and a few retries on
  429 and 5xx that honour `Retry-After`.
- Failures carry a short code that the UI translates. A reply from the remote server is cut to
  its first 300 characters in the message.

**Imports are read-only copies.** An imported incident keeps a reference to its source
(`external_record_ref`), shows "Imported from ServiceNow" with a link back, and can't be edited
in Murshid: the source tool stays the system of record. A sync is incremental from a watermark.
A run with any failure leaves the watermark where it was, so the next run reads those records
again. Every run is kept in the connection's history.

## Consequences

- Losing the key ring loses the stored credentials, not the data. A restored backup needs the
  keys that were active when it was taken, so keep old keys as long as the backups
  (`BACKUP-RESTORE.md`). Without them, admins re-enter those credentials.
- An on-premises tool on a private address needs a deployment setting, not just a tenant admin's
  click. That is deliberate.
- Two-way sync (writing back to ServiceNow or Jira) is out of scope. It would need conflict rules
  and a different trust model.
