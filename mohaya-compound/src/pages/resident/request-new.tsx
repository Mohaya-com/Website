import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Camera, CheckCircle2, X } from "lucide-react";
import { AppShell } from "@/layouts/app-shell";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import { useSession } from "@/features/auth/session";
import { CATEGORY_CODES, createRequest, MaintenanceError, uploadPhoto, type CategoryCode, type Priority } from "@/features/maintenance/api";
import { CATEGORY_ICON } from "@/features/maintenance/ui";

const MAX_PHOTOS = 3;
const MAX_BYTES = 5 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

export default function RequestNewPage() {
  const { t } = useTranslation();
  const { membership } = useSession();
  const [category, setCategory] = useState<CategoryCode | null>(null);
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<Priority>("normal");
  const [preferred, setPreferred] = useState("");
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [errors, setErrors] = useState<{ category?: string; description?: string; photos?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; reference: string; uploadFailed: boolean } | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => photos.forEach((p) => URL.revokeObjectURL(p.url)), [photos]);

  function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...photos];
    let bad = false;
    for (const f of Array.from(list)) {
      if (next.length >= MAX_PHOTOS) break;
      if (!TYPES.includes(f.type) || f.size > MAX_BYTES) { bad = true; continue; }
      next.push({ file: f, url: URL.createObjectURL(f) });
    }
    setPhotos(next);
    setErrors((e) => ({ ...e, photos: bad ? t("maintenance.errors.photoType") : undefined }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!category) errs.category = t("maintenance.errors.categoryRequired");
    if (description.trim().length < 5) errs.description = t("maintenance.errors.descriptionShort");
    setErrors(errs);
    if (errs.category || errs.description || !category) return;
    setBusy(true);
    try {
      const preferredAt = preferred ? new Date(`${preferred}:00+03:00`).toISOString() : null;
      const r = await createRequest({ category, description: description.trim(), priority, preferredAt, clientRequestId: requestId.current });
      let uploadFailed = false;
      for (const p of photos) {
        try { await uploadPhoto(membership?.compound_id ?? "", r.id, p.file); } catch { uploadFailed = true; }
      }
      setDone({ ...r, uploadFailed });
    } catch (err) {
      const code = err instanceof MaintenanceError ? err.message : "UNKNOWN";
      setErrors({ server: t(`maintenance.errors.${code}`, { defaultValue: t("maintenance.errors.UNKNOWN") }) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell role="RESIDENT" title={t("maintenance.newTitle")}>
      <div className="mx-auto grid w-full max-w-[600px] grid-cols-1 gap-5">
        {done ? (
          <section aria-live="polite" className="grid gap-4 rounded-lg border border-line bg-ivory p-5 text-center sm:p-6">
            <CheckCircle2 aria-hidden="true" className="mx-auto size-12 text-secondary" strokeWidth={1.5} />
            <h2 className="text-2xl font-extrabold">{t("maintenance.submittedTitle")}</h2>
            <p className="num text-muted">{t("maintenance.submittedBody", { ref: done.reference })}</p>
            {done.uploadFailed ? <Alert tone="warning" title={t("maintenance.errors.UPLOAD_FAILED")} /> : null}
            <Button size="lg" asChild><Link to={`/resident/requests/${done.id}`}>{t("maintenance.viewRequest")}</Link></Button>
          </section>
        ) : (
          <form onSubmit={submit} noValidate className="grid gap-5 rounded-lg border border-line bg-ivory p-4 sm:p-6">
            <fieldset aria-describedby={errors.category ? "cat-err" : undefined}>
              <legend className="mb-2 text-sm font-bold">{t("maintenance.categoryLabel")} <span aria-hidden="true" className="text-error">*</span></legend>
              <div className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-3 sm:grid-cols-4">
                {CATEGORY_CODES.map((c) => {
                  const Icon = CATEGORY_ICON[c];
                  const on = category === c;
                  return (
                    <label
                      key={c}
                      className={cn(
                        "flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border-2 p-2 text-center text-sm font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus",
                        on ? "border-primary bg-sage text-primary" : "border-line bg-ivory text-ink hover:border-primary/40",
                      )}
                    >
                      <input type="radio" name="category" value={c} checked={on} onChange={() => setCategory(c)} className="sr-only" />
                      <Icon aria-hidden="true" className="size-6" />
                      {t(`maintenance.categories.${c}`)}
                    </label>
                  );
                })}
              </div>
              {errors.category ? <p id="cat-err" role="alert" className="mt-2 text-xs font-bold text-error">{errors.category}</p> : null}
            </fieldset>

            <Field label={t("maintenance.description")} hint={t("maintenance.descriptionHint")} error={errors.description} required>
              {({ id, describedBy, invalid }) => (
                <Textarea id={id} aria-describedby={describedBy} aria-invalid={invalid} rows={4} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
              )}
            </Field>

            <fieldset>
              <legend className="mb-1.5 text-sm font-bold">{t("maintenance.priority")}</legend>
              <div className="grid grid-cols-2 gap-1.5 rounded-md bg-mist p-1.5">
                {(["normal", "urgent"] as const).map((p) => (
                  <label key={p} className={cn("grid min-h-11 cursor-pointer place-items-center rounded-sm text-sm font-bold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus",
                    priority === p ? (p === "urgent" ? "bg-error text-white" : "bg-primary text-white") : "text-ink")}>
                    <input type="radio" name="priority" value={p} checked={priority === p} onChange={() => setPriority(p)} className="sr-only" />
                    {t(`maintenance.priorities.${p}`)}
                  </label>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-muted">{t("maintenance.urgentHint")}</p>
            </fieldset>

            <Field label={t("maintenance.preferred")}>
              {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} type="datetime-local" value={preferred} onChange={(e) => setPreferred(e.target.value)} />}
            </Field>

            <div>
              <p className="mb-1.5 text-sm font-bold">{t("maintenance.photos")}</p>
              <div className="flex flex-wrap gap-2">
                {photos.map((p, i) => (
                  <div key={p.url} className="relative size-20 overflow-hidden rounded-md border border-line">
                    <img src={p.url} alt="" className="size-full object-cover" />
                    <button type="button" onClick={() => setPhotos(photos.filter((x) => x !== p))} aria-label={t("maintenance.removePhoto", { n: i + 1 })}
                      className="absolute end-0 top-0 grid size-11 place-items-start justify-items-end p-1">
                      <span className="grid size-6 place-items-center rounded-full bg-ink/75 text-white"><X aria-hidden="true" className="size-4" /></span>
                    </button>
                  </div>
                ))}
                {photos.length < MAX_PHOTOS ? (
                  <button type="button" onClick={() => fileRef.current?.click()}
                    className="grid size-20 place-items-center rounded-md border-2 border-dashed border-line text-muted hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-focus">
                    <span className="grid justify-items-center gap-1 text-xs font-bold"><Camera aria-hidden="true" className="size-6" />{t("maintenance.addPhoto")}</span>
                  </button>
                ) : null}
              </div>
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
              <p className="mt-1.5 text-xs text-muted">{t("maintenance.photosHint")}</p>
              {errors.photos ? <p role="alert" className="mt-1 text-xs font-bold text-error">{errors.photos}</p> : null}
            </div>

            {errors.server ? <Alert tone="error" title={errors.server} /> : null}
            <Button type="submit" size="lg" loading={busy}>{t("maintenance.submit")}</Button>
          </form>
        )}
      </div>
    </AppShell>
  );
}
