import { ExternalLink } from "lucide-react";
import {
  isSafeHttpUrl,
  type ExtractionCategory,
  type InvoiceData,
  type ResumeData,
} from "../types.ts";

interface StructuredPreviewProps {
  category: ExtractionCategory;
  data: InvoiceData | ResumeData;
}

function displayValue(value: string | null | undefined): string {
  return value && value.trim() ? value : "—";
}

function formatAmount(value: number | null | undefined, currency?: string | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const formatted = value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency ? `${currency} ${formatted}` : formatted;
}

function InvoicePreview({ invoice }: { invoice: InvoiceData }) {
  return (
    <div className="space-y-6 text-sm text-slate-800">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-5 border-b border-slate-200">
        <div>
          <p className="text-xs font-medium text-slate-500">Invoice Number</p>
          <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
            {displayValue(invoice.invoice_number)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Payment Status</p>
          <p className="mt-1 text-sm font-medium text-slate-900">
            {displayValue(invoice.payment_status)}
            {invoice.payment_method ? (
              <span className="text-slate-500 font-normal"> · {invoice.payment_method}</span>
            ) : null}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Issue Date</p>
          <p className="mt-1 font-mono text-xs text-slate-900 tabular-nums">
            {displayValue(invoice.invoice_date)}
          </p>
        </div>
        <div>
          <p className="text-xs font-medium text-slate-500">Due Date</p>
          <p className="mt-1 font-mono text-xs text-slate-900 tabular-nums">
            {displayValue(invoice.due_date)}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pb-5 border-b border-slate-200">
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">Seller</p>
          <p className="font-semibold text-slate-900">{displayValue(invoice.seller_name)}</p>
          {invoice.seller_address && <p className="text-xs text-slate-600">{invoice.seller_address}</p>}
          {invoice.seller_email && <p className="text-xs font-mono text-slate-600">{invoice.seller_email}</p>}
        </div>
        <div className="space-y-1">
          <p className="text-xs font-medium text-slate-500">Buyer</p>
          <p className="font-semibold text-slate-900">{displayValue(invoice.buyer_name)}</p>
          {invoice.buyer_address && <p className="text-xs text-slate-600">{invoice.buyer_address}</p>}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-700">
          Line Items ({invoice.line_items.length})
        </p>
        {invoice.line_items.length === 0 ? (
          <p className="text-xs text-slate-500 py-2">No itemized entries extracted.</p>
        ) : (
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Unit Price</th>
                  <th className="py-2.5 px-3 text-right">Tax %</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {invoice.line_items.map((item, idx) => (
                  <tr key={`${item.description}-${idx}`} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-3 text-slate-900">{item.description}</td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums">
                      {item.quantity !== null ? item.quantity : "—"}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums">
                      {item.unit_price !== null ? formatAmount(item.unit_price) : "—"}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums">
                      {item.tax_rate !== null ? `${item.tax_rate}%` : "—"}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-medium text-slate-900 tabular-nums">
                      {item.line_total !== null ? formatAmount(item.line_total) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="pt-2 flex justify-end">
        <dl className="w-full sm:w-64 space-y-2 text-xs">
          <div className="flex justify-between">
            <dt className="text-slate-500">Subtotal</dt>
            <dd className="font-mono text-slate-900 tabular-nums">
              {formatAmount(invoice.subtotal, invoice.currency)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Discount</dt>
            <dd className="font-mono text-slate-900 tabular-nums">
              {formatAmount(invoice.discount, invoice.currency)}
            </dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-slate-500">Tax</dt>
            <dd className="font-mono text-slate-900 tabular-nums">
              {formatAmount(invoice.tax_amount, invoice.currency)}
            </dd>
          </div>
          <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-semibold">
            <dt className="text-slate-900">Total Amount</dt>
            <dd className="font-mono text-slate-900 tabular-nums">
              {formatAmount(invoice.total_amount, invoice.currency)}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

function ResumePreview({ resume }: { resume: ResumeData }) {
  return (
    <div className="space-y-6 text-sm text-slate-800">
      <div className="pb-4 border-b border-slate-200 space-y-1.5">
        <h3 className="text-lg font-semibold text-slate-900">
          {displayValue(resume.full_name)}
        </h3>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
          {resume.email && <span className="font-mono">{resume.email}</span>}
          {resume.email && (resume.phone_number || resume.address) && <span aria-hidden="true">·</span>}
          {resume.phone_number && <span className="font-mono tabular-nums">{resume.phone_number}</span>}
          {resume.phone_number && resume.address && <span aria-hidden="true">·</span>}
          {resume.address && <span>{resume.address}</span>}
        </div>
        {(isSafeHttpUrl(resume.linkedin_url) || isSafeHttpUrl(resume.github_url)) && (
          <div className="flex flex-wrap gap-4 pt-1 text-xs">
            {isSafeHttpUrl(resume.linkedin_url) && (
              <a
                href={resume.linkedin_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 hover:underline"
              >
                LinkedIn <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {isSafeHttpUrl(resume.github_url) && (
              <a
                href={resume.github_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-blue-700 hover:underline"
              >
                GitHub <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>

      {resume.professional_summary && (
        <section className="space-y-1.5">
          <h4 className="text-xs font-semibold text-slate-500">Professional Summary</h4>
          <p className="text-xs leading-relaxed text-slate-700">{resume.professional_summary}</p>
        </section>
      )}

      {resume.skills.length > 0 && (
        <section className="space-y-1.5">
          <h4 className="text-xs font-semibold text-slate-500">Skills</h4>
          <p className="text-xs leading-relaxed text-slate-800">{resume.skills.join(" · ")}</p>
        </section>
      )}

      {resume.work_experience.length > 0 && (
        <section className="space-y-3">
          <h4 className="text-xs font-semibold text-slate-500">Work Experience</h4>
          <div className="space-y-4">
            {resume.work_experience.map((exp, idx) => (
              <div key={`${exp.company}-${idx}`} className="pb-3 border-b border-slate-100 last:border-b-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900">
                    {exp.job_title ? `${exp.job_title} · ${exp.company}` : exp.company}
                  </p>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {[exp.start_date, exp.end_date].filter(Boolean).join(" – ") || "—"}
                  </span>
                </div>
                {exp.responsibilities.length > 0 && (
                  <ul className="mt-1.5 list-disc pl-4 space-y-1 text-xs text-slate-700 leading-relaxed">
                    {exp.responsibilities.map((item, rIdx) => (
                      <li key={rIdx}>{item}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {resume.education.length > 0 && (
        <section className="space-y-2.5">
          <h4 className="text-xs font-semibold text-slate-500">Education</h4>
          <div className="space-y-2.5">
            {resume.education.map((edu, idx) => (
              <div key={`${edu.institution}-${idx}`} className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900">{edu.institution}</p>
                  <p className="text-xs text-slate-600">
                    {[edu.degree, edu.field_of_study].filter(Boolean).join(" in ") || "—"}
                    {edu.grade_or_cgpa ? ` · ${edu.grade_or_cgpa}` : ""}
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {[edu.start_date, edu.end_date].filter(Boolean).join(" – ") || "—"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {resume.projects.length > 0 && (
        <section className="space-y-3">
          <h4 className="text-xs font-semibold text-slate-500">Projects</h4>
          <div className="space-y-3">
            {resume.projects.map((proj, idx) => (
              <div key={`${proj.project_name}-${idx}`}>
                <p className="text-xs font-semibold text-slate-900">{proj.project_name}</p>
                {proj.description && (
                  <p className="mt-0.5 text-xs text-slate-700 leading-relaxed">{proj.description}</p>
                )}
                {proj.technologies_used.length > 0 && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    {proj.technologies_used.join(" · ")}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {(resume.certifications.length > 0 || resume.languages.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200">
          {resume.certifications.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-slate-500">Certifications</h4>
              <p className="mt-1 text-xs text-slate-700">{resume.certifications.join(" · ")}</p>
            </div>
          )}
          {resume.languages.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-slate-500">Languages</h4>
              <p className="mt-1 text-xs text-slate-700">{resume.languages.join(" · ")}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function StructuredPreview({ category, data }: StructuredPreviewProps) {
  if (category === "invoice") {
    return <InvoicePreview invoice={data as InvoiceData} />;
  }
  return <ResumePreview resume={data as ResumeData} />;
}
