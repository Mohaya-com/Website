# Key and secret rotation

Every secret Murshid uses lives outside the code: in `.env` for local work, and in the
deployment's secret manager (a Kubernetes Secret fed by Vault, a cloud KMS-backed store, or the
bank's HSM tooling) in production. This page lists each one, what it protects, and how to
rotate it without losing data. Record each rotation in the change calendar (Murshid's own
change module works) with the date and who did it; never record the value.

| Secret | Protects | Rotation | Downtime |
| --- | --- | --- | --- |
| `SECRETS_KEYRING` / `SECRETS_ACTIVE_KEY` | Integration credentials (ServiceNow, Jira, Teams webhook, Graph) | Add a key, switch, `pnpm secrets:rotate`, remove the old key | None |
| `BETTER_AUTH_SECRET` | Session cookies; stored TOTP secrets | Planned event; everyone signs in again and re-enrols MFA | Sign-out of all users |
| Database role passwords | `murshid_owner`, `murshid_app`, `murshid_platform` | `ALTER ROLE … PASSWORD`, update the secret, rolling restart | None (rolling) |
| SCIM tokens | The identity provider's provisioning access | New token, update the IdP, revoke the old token | None |
| Integration credentials | The bank's ITSM tool and Microsoft 365 | Issue new ones at the source, re-enter in Admin › Integrations | None |
| `S3_*`, `SMTP_PASSWORD`, AI and embeddings API keys | Evidence store, mail, model providers | Issue at the source, update the secret, rolling restart | None (rolling) |

## Integration secrets: the key ring

Integration secrets use envelope encryption (ADR 0025). Each secret is encrypted with its own
random data key (AES-256-GCM), and the data key is wrapped by a key-encryption key from
`SECRETS_KEYRING`. The ring holds several keys at once (`kid:base64key,kid2:base64key`), and
`SECRETS_ACTIVE_KEY` names the one used for new secrets. Every envelope records the id of the
key that wrapped it, so old and new keys work side by side during a rotation.

1. **Make a key.** `openssl rand -base64 32`. Give it an id that sorts and says when it was
   made, such as `k2027q1`. Generate it where the secret manager can store it directly, so the
   value is never pasted into a chat or a ticket.
2. **Add it to the ring on every instance.** Append `,k2027q1:<base64>` to `SECRETS_KEYRING`
   and keep `SECRETS_ACTIVE_KEY` on the old key. Roll out web and worker. Every instance can
   now read the new key, but none writes with it yet.
3. **Switch.** Set `SECRETS_ACTIVE_KEY=k2027q1` and roll out again. New and changed secrets are
   wrapped with the new key.
4. **Re-wrap the rest.** Run `pnpm secrets:rotate` once, from one place: the migrate job or a
   one-off pod with the owner database URL. It unwraps each data key with its old key and wraps
   it again with the active key. The secrets themselves are not decrypted and re-encrypted.
   Each tenant's changes are one transaction with the reason
   `secrets: re-wrapped under key k2027q1` in the audit log. The command is safe to run again.
   It ends with one of two lines:
   - `No secret uses another key: the old key can be removed`, or
   - `Still under other keys: …`, followed by the connections it could not re-wrap. Their old
     key is missing from the ring; re-enter those credentials in Admin › Integrations.
5. **Remove the old key** from `SECRETS_KEYRING` and roll out. Keep a sealed copy of the old key
   until the oldest backup that might need it has expired (see the retention in
   BACKUP-RESTORE.md): a restored backup's secrets are wrapped with the keys that were active
   when it was taken.

A production build refuses a key whose bytes start with `dev-only`, and refuses an
`SECRETS_ACTIVE_KEY` that is not in the ring. Rotate at least yearly, and at once if a key may
have been exposed. If a key was exposed, also issue new credentials at each source (step 5 of
the table): re-wrapping protects stored values, but cannot un-leak a credential.

## BETTER_AUTH_SECRET

This secret signs session cookies and encrypts each user's stored TOTP secret. Changing it
signs everyone out, and makes the stored TOTP secrets unreadable, so users have to set up MFA
again. Treat it as a planned event:

1. Announce a window. Make sure at least two platform administrators can set up MFA again at
   once: break-glass access needs them.
2. Set a new random value of 32 bytes or more (`openssl rand -base64 48`) and roll out web and
   worker together.
3. Clear the old TOTP enrolments, so that sign-in asks users to set MFA up again. Do it as the
   owner role, in the same window, with a change record. Clear both the secrets and the flag:
   with the flag still set, sign-in would ask for a code that can no longer be checked.

   ```sql
   BEGIN;
   DELETE FROM auth.two_factor;
   UPDATE auth."user" SET two_factor_enabled = false;
   COMMIT;
   ```
4. Users sign in with their password (or SSO) and set MFA up again at `/mfa/setup`.

With SSO, sign-in goes through the bank's identity provider and MFA is enforced there. Only
local accounts are affected by step 4.

## Database role passwords

The three login roles are created by `pnpm db:bootstrap` with `NOSUPERUSER NOBYPASSRLS`.
Rotate one role at a time:

1. `ALTER ROLE murshid_app PASSWORD '<new>';` as a superuser. Use `\password murshid_app` in
   psql, so the value isn't kept in the shell history.
2. Update `DATABASE_URL` (or `DATABASE_OWNER_URL`, `DATABASE_PLATFORM_URL`) in the secret
   manager.
3. Roll out. Existing pooled connections keep working until they close, and new ones use the
   new password.

## SCIM tokens

Admin › Provisioning (SCIM) creates a token and shows it once. Only its SHA-256 is stored.
To rotate:

1. Create a token named for the IdP and the date.
2. Paste it into the IdP's provisioning settings and test the connection.
3. Revoke the old token. The page shows each token's last use, so you can confirm the IdP has
   moved before you revoke.

A revoked token stops working at the next request.

## Integration credentials

Issue the new password, API token, webhook URL or client secret in the source system. Then
enter it in Admin › Integrations and save. The old value is replaced (sealed with the active
key) and never shown again. Run **Test** to confirm, then disable the old credential at the
source.
