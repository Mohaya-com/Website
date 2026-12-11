import { z } from "zod";
import { normalizeSaudiMobile, toLatinDigits } from "@/lib/digits";

// The CSP forbids eval; without this zod probes `new Function` at load and logs a CSP violation.
z.config({ jitless: true });

export const LOGIN_ROLES = ["RESIDENT", "SECURITY_GUARD", "ADMIN"] as const;
export type LoginRole = (typeof LOGIN_ROLES)[number];

export const ROLE_FROM_QUERY: Record<string, LoginRole> = { resident: "RESIDENT", guard: "SECURITY_GUARD", admin: "ADMIN" };

export const loginFormSchema = z.object({
  identifier: z.string().transform((v) => toLatinDigits(v).trim()).pipe(z.string().min(1, "required")),
  password: z.string().min(1, "required"),
  remember: z.boolean(),
});
export type LoginForm = z.input<typeof loginFormSchema>;

export const mfaCodeSchema = z.object({
  code: z.string().transform((v) => toLatinDigits(v).replace(/\s/g, "")).pipe(z.string().regex(/^\d{6}$/, "mfaCodeInvalid")),
});

export const registerFormSchema = z
  .object({
    villaNumber: z.string().transform((v) => toLatinDigits(v).trim().toUpperCase()).pipe(z.string().regex(/^[0-9A-Z-]{1,10}$/, "villaInvalid")),
    fullName: z.string().trim().min(3, "nameTooShort").max(120),
    mobile: z.string().refine((v) => normalizeSaudiMobile(v) !== null, "mobileInvalid"),
    nationalId: z.string().refine((v) => /^\d{10}$/.test(toLatinDigits(v).replace(/[\s-]/g, "")), "nationalIdInvalid"),
    password: z
      .string()
      .min(8, "passwordTooShort")
      .max(72, "passwordTooLong")
      .refine((p) => /\p{L}/u.test(p) && /\d/.test(toLatinDigits(p)), "passwordTooWeak"),
    confirmPassword: z.string(),
    consent: z.literal(true, { message: "consentRequired" }),
  })
  .refine((d) => d.password === d.confirmPassword, { message: "passwordsDoNotMatch", path: ["confirmPassword"] });
export type RegisterForm = z.input<typeof registerFormSchema>;

export const changePasswordFormSchema = z
  .object({
    currentPassword: z.string().min(1, "currentRequired"),
    newPassword: z
      .string()
      .min(8, "passwordTooShort")
      .max(72, "passwordTooLong")
      .refine((p) => /\p{L}/u.test(p) && /\d/.test(toLatinDigits(p)), "passwordTooWeak"),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { message: "passwordsDoNotMatch", path: ["confirmPassword"] })
  .refine((d) => d.newPassword !== d.currentPassword, { message: "samePassword", path: ["newPassword"] });
export type ChangePasswordForm = z.input<typeof changePasswordFormSchema>;
