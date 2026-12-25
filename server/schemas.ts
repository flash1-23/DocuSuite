import { z } from "zod";
import type { ExtractionCategory } from "./config.ts";

export const EMAIL_REGEX = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/**
 * Validate optional email syntax while accepting null/empty as null.
 * Rejects non-string/non-null inputs strictly.
 */
const optionalEmailSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed === "" ? null : trimmed;
    }
    return value;
  },
  z
    .string()
    .regex(EMAIL_REGEX, "Invalid email address format.")
    .nullable()
);

/**
 * Validate optional http/https URL strictly, blocking javascript:/data: schemes.
 */
const optionalUrlSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed === "" ? null : trimmed;
    }
    return value;
  },
  z
    .string()
    .refine((val) => {
      try {
        const parsed = new URL(val);
        return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.host);
      } catch {
        return false;
      }
    }, "URL must start with http:// or https:// and include a valid host.")
    .nullable()
);

const optionalTrimmedString = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return null;
    if (typeof value === "string") {
      return value.trim();
    }
    return value;
  },
  z.string().nullable()
);

const requiredTrimmedString = z.string().trim().min(1, "Field must not be empty.");

const strictOptionalNumber = (fieldName: string, opts?: { min?: number; max?: number }) =>
  z.preprocess(
    (value) => (value === undefined ? null : value),
    z
      .union([z.number().finite(), z.null()])
      .superRefine((val, ctx) => {
        if (val === null) return;
        if (opts?.min !== undefined && val < opts.min) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${fieldName} must be >= ${opts.min}.`,
          });
        }
        if (opts?.max !== undefined && val > opts.max) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${fieldName} must be <= ${opts.max}.`,
          });
        }
      })
  );

const stringArrayWithDefault = z
  .array(z.string().trim())
  .optional()
  .transform((arr) => arr ?? []);

export const InvoiceItemSchema = z
  .object({
    description: requiredTrimmedString,
    quantity: strictOptionalNumber("quantity", { min: 0 }),
    unit_price: strictOptionalNumber("unit_price", { min: 0 }),
    tax_rate: strictOptionalNumber("tax_rate", { min: 0, max: 100 }),
    line_total: strictOptionalNumber("line_total", { min: 0 }),
  })
  .strict();

export const InvoiceSchema = z
  .object({
    invoice_number: optionalTrimmedString,
    invoice_date: optionalTrimmedString,
    due_date: optionalTrimmedString,
    seller_name: optionalTrimmedString,
    seller_address: optionalTrimmedString,
    seller_email: optionalEmailSchema,
    buyer_name: optionalTrimmedString,
    buyer_address: optionalTrimmedString,
    currency: z.preprocess(
      (value) => {
        if (value === undefined || value === null) return null;
        if (typeof value === "string") return value.trim();
        return value;
      },
      z.string().max(10, "currency must be 10 characters or fewer.").nullable()
    ),
    subtotal: strictOptionalNumber("subtotal", { min: 0 }),
    tax_amount: strictOptionalNumber("tax_amount", { min: 0 }),
    discount: strictOptionalNumber("discount", { min: 0 }),
    total_amount: strictOptionalNumber("total_amount", { min: 0 }),
    payment_status: optionalTrimmedString,
    payment_method: optionalTrimmedString,
    line_items: z
      .array(InvoiceItemSchema)
      .optional()
      .transform((arr) => arr ?? []),
  })
  .strict();

export const EducationSchema = z
  .object({
    institution: requiredTrimmedString,
    degree: optionalTrimmedString,
    field_of_study: optionalTrimmedString,
    start_date: optionalTrimmedString,
    end_date: optionalTrimmedString,
    grade_or_cgpa: optionalTrimmedString,
  })
  .strict();

export const WorkExperienceSchema = z
  .object({
    company: requiredTrimmedString,
    job_title: optionalTrimmedString,
    start_date: optionalTrimmedString,
    end_date: optionalTrimmedString,
    responsibilities: stringArrayWithDefault,
  })
  .strict();

export const ProjectSchema = z
  .object({
    project_name: requiredTrimmedString,
    description: optionalTrimmedString,
    technologies_used: stringArrayWithDefault,
  })
  .strict();

export const ResumeSchema = z
  .object({
    full_name: optionalTrimmedString,
    email: optionalEmailSchema,
    phone_number: optionalTrimmedString,
    address: optionalTrimmedString,
    professional_summary: optionalTrimmedString,
    skills: stringArrayWithDefault,
    education: z
      .array(EducationSchema)
      .optional()
      .transform((arr) => arr ?? []),
    work_experience: z
      .array(WorkExperienceSchema)
      .optional()
      .transform((arr) => arr ?? []),
    projects: z
      .array(ProjectSchema)
      .optional()
      .transform((arr) => arr ?? []),
    certifications: stringArrayWithDefault,
    languages: stringArrayWithDefault,
    linkedin_url: optionalUrlSchema,
    github_url: optionalUrlSchema,
  })
  .strict();

export type InvoiceItem = z.infer<typeof InvoiceItemSchema>;
export type Invoice = z.infer<typeof InvoiceSchema>;
export type Education = z.infer<typeof EducationSchema>;
export type WorkExperience = z.infer<typeof WorkExperienceSchema>;
export type Project = z.infer<typeof ProjectSchema>;
export type Resume = z.infer<typeof ResumeSchema>;

export const SCHEMA_REGISTRY: Record<ExtractionCategory, z.ZodTypeAny> = {
  invoice: InvoiceSchema,
  resume: ResumeSchema,
};

/**
 * Standard JSON Schema definitions passed to Gemini `response_format`
 * using lowercase JSON Schema types as required by @google/genai.
 */
export const INVOICE_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    invoice_number: { type: ["string", "null"], description: "Unique invoice identifier." },
    invoice_date: { type: ["string", "null"], description: "Date issued (YYYY-MM-DD when possible)." },
    due_date: { type: ["string", "null"], description: "Payment due date (YYYY-MM-DD when possible)." },
    seller_name: { type: ["string", "null"], description: "Vendor or issuing organization name." },
    seller_address: { type: ["string", "null"], description: "Vendor postal address." },
    seller_email: { type: ["string", "null"], description: "Vendor contact email address." },
    buyer_name: { type: ["string", "null"], description: "Customer or recipient name." },
    buyer_address: { type: ["string", "null"], description: "Customer billing address." },
    currency: { type: ["string", "null"], description: "Currency code or symbol (e.g. USD, INR, EUR)." },
    subtotal: { type: ["number", "null"], description: "Subtotal before tax and discounts." },
    tax_amount: { type: ["number", "null"], description: "Total tax charged." },
    discount: { type: ["number", "null"], description: "Discount amount applied." },
    total_amount: { type: ["number", "null"], description: "Grand total payable." },
    payment_status: { type: ["string", "null"], description: "Status such as Paid, Unpaid, Pending, or Overdue." },
    payment_method: { type: ["string", "null"], description: "Payment method such as Bank Transfer, Card, or UPI." },
    line_items: {
      type: "array",
      description: "List of itemized invoice entries.",
      items: {
        type: "object",
        properties: {
          description: { type: "string", description: "Description of the billed product or service." },
          quantity: { type: ["number", "null"], description: "Quantity billed." },
          unit_price: { type: ["number", "null"], description: "Unit price before tax." },
          tax_rate: { type: ["number", "null"], description: "Tax rate percentage (0-100)." },
          line_total: { type: ["number", "null"], description: "Total amount for this line item." },
        },
        required: ["description"],
      },
    },
  },
  required: [
    "invoice_number",
    "invoice_date",
    "due_date",
    "seller_name",
    "seller_address",
    "seller_email",
    "buyer_name",
    "buyer_address",
    "currency",
    "subtotal",
    "tax_amount",
    "discount",
    "total_amount",
    "payment_status",
    "payment_method",
    "line_items",
  ],
};

export const RESUME_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    full_name: { type: ["string", "null"], description: "Candidate's full name." },
    email: { type: ["string", "null"], description: "Primary email address." },
    phone_number: { type: ["string", "null"], description: "Contact telephone number." },
    address: { type: ["string", "null"], description: "City, state, country, or postal address." },
    professional_summary: { type: ["string", "null"], description: "Brief career overview or objective." },
    skills: { type: "array", items: { type: "string" }, description: "Technical and soft skills." },
    education: {
      type: "array",
      items: {
        type: "object",
        properties: {
          institution: { type: "string" },
          degree: { type: ["string", "null"] },
          field_of_study: { type: ["string", "null"] },
          start_date: { type: ["string", "null"] },
          end_date: { type: ["string", "null"] },
          grade_or_cgpa: { type: ["string", "null"] },
        },
        required: ["institution"],
      },
    },
    work_experience: {
      type: "array",
      items: {
        type: "object",
        properties: {
          company: { type: "string" },
          job_title: { type: ["string", "null"] },
          start_date: { type: ["string", "null"] },
          end_date: { type: ["string", "null"] },
          responsibilities: { type: "array", items: { type: "string" } },
        },
        required: ["company"],
      },
    },
    projects: {
      type: "array",
      items: {
        type: "object",
        properties: {
          project_name: { type: "string" },
          description: { type: ["string", "null"] },
          technologies_used: { type: "array", items: { type: "string" } },
        },
        required: ["project_name"],
      },
    },
    certifications: { type: "array", items: { type: "string" } },
    languages: { type: "array", items: { type: "string" } },
    linkedin_url: { type: ["string", "null"] },
    github_url: { type: ["string", "null"] },
  },
  required: [
    "full_name",
    "email",
    "phone_number",
    "address",
    "professional_summary",
    "skills",
    "education",
    "work_experience",
    "projects",
    "certifications",
    "languages",
    "linkedin_url",
    "github_url",
  ],
};

export const JSON_SCHEMA_REGISTRY: Record<ExtractionCategory, Record<string, unknown>> = {
  invoice: INVOICE_JSON_SCHEMA,
  resume: RESUME_JSON_SCHEMA,
};
