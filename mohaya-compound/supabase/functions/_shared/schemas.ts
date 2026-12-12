import { z } from "zod";
import { normalizeSaudiMobile, toLatinDigits } from "./digits.ts";
import { normalizeIdentityNumber } from "./identity.ts";

export const ROLES = ["RESIDENT", "SECURITY_GUARD", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

/** Password policy: 8–72 chars (bcrypt limit), at least one letter and one digit. */
export const passwordSchema = z
  .string()
  .min(8, "PASSWORD_TOO_SHORT")
  .max(72, "PASSWORD_TOO_LONG")
  .refine((p) => /\p{L}/u.test(p) && /\d/.test(toLatinDigits(p)), "PASSWORD_TOO_WEAK");

export const villaNumberSchema = z
  .string()
  .transform((v) => toLatinDigits(v).trim().toUpperCase())
  .pipe(z.string().regex(/^[0-9A-Z-]{1,10}$/, "INVALID_VILLA"));

export const loginSchema = z.object({
  role: z.enum(ROLES),
  identifier: z.string().transform((v) => toLatinDigits(v).trim()).pipe(z.string().min(1).max(60)),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z
  .object({
    villaNumber: villaNumberSchema,
    fullName: z.string().trim().min(3, "NAME_TOO_SHORT").max(120),
    mobile: z.string().transform((v, ctx) => {
      const n = normalizeSaudiMobile(v);
      if (!n) ctx.addIssue({ code: "custom", message: "INVALID_MOBILE" });
      return n ?? "";
    }),
    nationalId: z.string().transform((v, ctx) => {
      const n = normalizeIdentityNumber(v);
      if (!n) ctx.addIssue({ code: "custom", message: "INVALID_NATIONAL_ID" });
      return n ?? "";
    }),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, { message: "PASSWORDS_DO_NOT_MATCH", path: ["confirmPassword"] });
export type RegisterInput = z.infer<typeof registerSchema>;

export const createStaffSchema = z.object({
  compoundId: z.uuid(),
  role: z.enum(["SECURITY_GUARD", "ADMIN"]),
  fullName: z.string().trim().min(3).max(120),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,40}$/, "INVALID_USERNAME"),
  employeeId: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, "INVALID_EMPLOYEE_ID").optional().or(z.literal("")),
  mobile: z.string().optional().transform((v, ctx) => {
    if (!v) return null;
    const n = normalizeSaudiMobile(v);
    if (!n) ctx.addIssue({ code: "custom", message: "INVALID_MOBILE" });
    return n;
  }),
  password: passwordSchema,
});
export type CreateStaffInput = z.infer<typeof createStaffSchema>;

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "INVALID_INPUT";
}

export const deliveryWorkerSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("lookup"),
    compoundId: z.uuid(),
    nationalId: z.string().transform((v, ctx) => {
      const n = normalizeIdentityNumber(v);
      if (!n) ctx.addIssue({ code: "custom", message: "INVALID_NATIONAL_ID" });
      return n ?? "";
    }),
  }),
  z.object({
    action: z.literal("create"),
    compoundId: z.uuid(),
    fullName: z.string().trim().min(3, "NAME_TOO_SHORT").max(120),
    nationalId: z.string().optional().transform((v, ctx) => {
      if (!v || !v.trim()) return null;
      const n = normalizeIdentityNumber(v);
      if (!n) ctx.addIssue({ code: "custom", message: "INVALID_NATIONAL_ID" });
      return n;
    }),
    idExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "INVALID_DATE").optional().or(z.literal("")),
    mobile: z.string().optional().transform((v, ctx) => {
      if (!v || !v.trim()) return null;
      const n = normalizeSaudiMobile(v);
      if (!n) ctx.addIssue({ code: "custom", message: "INVALID_MOBILE" });
      return n;
    }),
  }),
]);
