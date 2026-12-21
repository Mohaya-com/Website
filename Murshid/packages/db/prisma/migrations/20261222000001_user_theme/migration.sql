-- Each user's choice of look (ADR 0030): 'classic' or 'motion'. NULL means "not chosen yet", which
-- renders the default (classic). Nullable, so the previous release keeps working on this schema.
ALTER TABLE auth."user" ADD COLUMN "theme" TEXT;
ALTER TABLE auth."user"
  ADD CONSTRAINT user_theme_known CHECK ("theme" IS NULL OR "theme" IN ('classic', 'motion'));
