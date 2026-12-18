import { z } from "zod";

/**
 * Framework pack format, murshid.framework/v1 (docs/ARCHITECTURE.md §8).
 *
 * Codes and versions must be quoted strings in YAML: unquoted 3.10 would be read as the
 * number 3.1. Text is { ar, en }; either may be empty while the official text is pending.
 */

export const PACK_SCHEMA_ID = "murshid.framework/v1";

const quoted = (what: string, example: string) =>
  z.string({
    error: (issue) =>
      issue.input === undefined
        ? `${what} is required`
        : `${what} must be a quoted string, for example "${example}"`,
  });

export const PackText = z
  .object({ ar: z.string().default(""), en: z.string().default("") })
  .strict()
  .refine((t) => t.ar.length <= 20_000 && t.en.length <= 20_000, "text is too long");

export const TextStatus = z.enum(["official", "working", "pending"]);
export const RequirementType = z.enum(["governance", "policy", "process", "technical", "reporting"]);
export const MappingRelation = z.enum(["equivalent", "partial", "related"]);

const ItemCode = quoted("code", "3.3.8").regex(
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/,
  "code may contain letters, digits, '.', '-' and '_'",
);
const FrameworkCode = quoted("code", "SAMA-ITGF").regex(
  /^[A-Z][A-Z0-9-]{1,31}$/,
  "framework code must be upper case, for example SAMA-ITGF",
);
const ControlRef = z
  .string()
  .regex(
    /^[A-Z][A-Z0-9-]{1,31}:[A-Za-z0-9][A-Za-z0-9._-]{0,47}$/,
    'a control reference looks like "SAMA-ITGF:3.3.8"',
  );

export const PackRequirement = z
  .object({
    code: ItemCode,
    type: RequirementType.default("process"),
    text: PackText,
    textStatus: TextStatus.default("pending"),
    evidence: z.array(z.string().min(1).max(64)).default([]),
  })
  .strict();

export interface PackControlInput {
  code: string;
  title: z.input<typeof PackText>;
  titleStatus?: z.infer<typeof TextStatus>;
  principle?: z.input<typeof PackText>;
  objective?: z.input<typeof PackText>;
  textStatus?: z.infer<typeof TextStatus>;
  requirements?: z.input<typeof PackRequirement>[];
  controls?: PackControlInput[];
}

export interface PackControl {
  code: string;
  title: z.infer<typeof PackText>;
  titleStatus: z.infer<typeof TextStatus>;
  principle?: z.infer<typeof PackText>;
  objective?: z.infer<typeof PackText>;
  textStatus: z.infer<typeof TextStatus>;
  requirements: z.infer<typeof PackRequirement>[];
  controls: PackControl[];
}

export const PackControlSchema: z.ZodType<PackControl, PackControlInput> = z.lazy(() =>
  z
    .object({
      code: ItemCode,
      title: PackText,
      titleStatus: TextStatus.default("pending"),
      principle: PackText.optional(),
      objective: PackText.optional(),
      textStatus: TextStatus.default("pending"),
      requirements: z.array(PackRequirement).default([]),
      controls: z.array(PackControlSchema).default([]),
    })
    .strict(),
);

export const PackDomain = z
  .object({
    code: ItemCode,
    title: PackText,
    titleStatus: TextStatus.default("pending"),
    controls: z.array(PackControlSchema).default([]),
  })
  .strict();

export const PackLevel = z
  .object({
    level: z.number().int().min(0).max(5),
    name: PackText,
    description: PackText.optional(),
    textStatus: TextStatus.default("pending"),
  })
  .strict();

export const PackCriterion = z
  .object({
    level: z.number().int().min(0).max(5),
    code: ItemCode,
    /** Omit for a generic criterion that applies to every control. */
    control: ItemCode.optional(),
    text: PackText,
    textStatus: TextStatus.default("pending"),
    evidence: z.array(z.string().min(1).max(64)).default([]),
  })
  .strict();

export const PackMaturityModel = z
  .object({
    name: PackText.optional(),
    levels: z.array(PackLevel).default([]),
    criteria: z.array(PackCriterion).default([]),
  })
  .strict();

export const PackMapping = z
  .object({
    from: ControlRef,
    to: ControlRef,
    relation: MappingRelation,
    strength: z.number().min(0).max(1).optional(),
  })
  .strict();

export const FrameworkPackSchema = z
  .object({
    schema: z.literal(PACK_SCHEMA_ID, { error: `schema must be "${PACK_SCHEMA_ID}"` }),
    code: FrameworkCode,
    version: quoted("version", "1.0").min(1).max(32),
    status: z.enum(["draft", "published"]).default("published"),
    stub: z.boolean().default(false),
    effectiveDate: z.iso.date().optional(),
    sourceNote: z.string().max(4000).optional(),
    issuer: PackText,
    name: PackText,
    description: PackText.optional(),
    maturityModel: PackMaturityModel.optional(),
    domains: z.array(PackDomain).default([]),
    mappings: z.array(PackMapping).default([]),
  })
  .strict()
  .superRefine((pack, ctx) => {
    const seen = new Map<string, (string | number)[]>();
    const unique = (key: string, path: (string | number)[], label: string) => {
      if (seen.has(key)) ctx.addIssue({ code: "custom", path, message: `duplicate ${label}` });
      else seen.set(key, path);
    };
    const controlCodes = new Set<string>();
    pack.domains.forEach((d, di) => {
      unique(`domain:${d.code}`, ["domains", di, "code"], `domain code "${d.code}"`);
      const walk = (controls: PackControl[], path: (string | number)[]) =>
        controls.forEach((c, ci) => {
          const p = [...path, ci];
          unique(`control:${c.code}`, [...p, "code"], `control code "${c.code}"`);
          controlCodes.add(c.code);
          c.requirements.forEach((r, ri) =>
            unique(
              `req:${c.code}#${r.code}`,
              [...p, "requirements", ri, "code"],
              `requirement code "${r.code}" in control ${c.code}`,
            ),
          );
          walk(c.controls, [...p, "controls"]);
        });
      walk(d.controls, ["domains", di, "controls"]);
    });
    if (pack.stub && controlCodes.size > 0) {
      ctx.addIssue({ code: "custom", path: ["stub"], message: "a stub pack must not contain controls" });
    }
    const model = pack.maturityModel;
    if (model) {
      const levels = new Set<number>();
      model.levels.forEach((l, li) => {
        if (levels.has(l.level))
          ctx.addIssue({
            code: "custom",
            path: ["maturityModel", "levels", li, "level"],
            message: `duplicate level ${l.level}`,
          });
        levels.add(l.level);
      });
      model.criteria.forEach((c, ci) => {
        unique(
          `criterion:${c.code}`,
          ["maturityModel", "criteria", ci, "code"],
          `criterion code "${c.code}"`,
        );
        if (!levels.has(c.level)) {
          ctx.addIssue({
            code: "custom",
            path: ["maturityModel", "criteria", ci, "level"],
            message: `level ${c.level} is not defined in maturityModel.levels`,
          });
        }
        if (c.control && !controlCodes.has(c.control)) {
          ctx.addIssue({
            code: "custom",
            path: ["maturityModel", "criteria", ci, "control"],
            message: `unknown control "${c.control}"`,
          });
        }
      });
    }
    pack.mappings.forEach((m, mi) => {
      const [fw, code] = m.from.split(":") as [string, string];
      if (fw !== pack.code) {
        ctx.addIssue({
          code: "custom",
          path: ["mappings", mi, "from"],
          message: `"from" must reference this framework (${pack.code})`,
        });
      } else if (!controlCodes.has(code)) {
        ctx.addIssue({
          code: "custom",
          path: ["mappings", mi, "from"],
          message: `unknown control "${code}"`,
        });
      }
      unique(`mapping:${m.from}->${m.to}`, ["mappings", mi], `mapping ${m.from} -> ${m.to}`);
    });
  });

export type FrameworkPack = z.infer<typeof FrameworkPackSchema>;
export type FrameworkPackInput = z.input<typeof FrameworkPackSchema>;
