-- Better Auth keys single-use records (SAML assertion IDs, among others) by an id derived from
-- the value they guard, so that a second insert of the same value fails. With a custom id
-- generator that id is a base64url digest, not a UUID. Verification rows are short-lived and
-- nothing references them, so the column becomes text.
ALTER TABLE "auth"."verification" ALTER COLUMN "id" SET DATA TYPE TEXT;
