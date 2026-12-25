import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Check, Copy, Download, FileUp, Loader2 } from "lucide-react";
import {
  type AppConfigResponse,
  type ExtractionCategory,
  type ExtractionResponse,
  type ValidationIssue,
} from "../types.ts";
import { StructuredPreview } from "./StructuredPreview.tsx";

interface JsonExtractorViewProps {
  config: AppConfigResponse | null;
  lastResult: ExtractionResponse | null;
  onResultChange: (result: ExtractionResponse | null) => void;
  onDownloadTriggerRef: (fn: (() => Promise<void>) | null) => void;
}

type StatusVariant = "idle" | "loading" | "success" | "error";

export function JsonExtractorView({
  config,
  lastResult,
  onResultChange,
  onDownloadTriggerRef,
}: JsonExtractorViewProps) {
  const maxChars = config?.defaults.maxDocumentChars ?? 25000;

  const [category, setCategory] = useState<ExtractionCategory>("invoice");
  const [documentText, setDocumentText] = useState("");
  const [outputTab, setOutputTab] = useState<"json" | "preview">("json");

  const [isExtracting, setIsExtracting] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [loadedFileLabel, setLoadedFileLabel] = useState<string | null>(null);

  const [statusLabel, setStatusLabel] = useState("Ready");
  const [statusVariant, setStatusVariant] = useState<StatusVariant>("idle");
  const [banner, setBanner] = useState<{
    message: string;
    variant: "success" | "error" | "warn";
  } | null>(null);
  const [validationErrors, setValidationErrors] = useState<ValidationIssue[]>([]);
  const [copied, setCopied] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const charCount = documentText.length;
  const overLimit = charCount > maxChars;

  async function loadSample(targetCategory: ExtractionCategory) {
    setCategory(targetCategory);
    setBanner(null);
    setValidationErrors([]);
    setLoadedFileLabel(null);
    try {
      const res = await fetch(`/api/extractor/sample/${encodeURIComponent(targetCategory)}`);
      const payload = await res.json();
      if (!res.ok) {
        setBanner({
          message: payload.error || "Failed to load sample document.",
          variant: "error",
        });
        return;
      }
      setDocumentText(payload.text || "");
      setStatusLabel("Sample Loaded");
      setStatusVariant("idle");
    } catch {
      setBanner({
        message: "Network error while loading sample document.",
        variant: "error",
      });
    }
  }

  async function parseUploadedFile(file: File) {
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".pdf") && !lower.endsWith(".txt")) {
      setBanner({
        message: "Unsupported file type. Upload a PDF or TXT document.",
        variant: "error",
      });
      return;
    }

    setIsParsingFile(true);
    setBanner(null);
    setValidationErrors([]);

    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/extractor/parse-file", {
        method: "POST",
        body: formData,
      });
      const payload = await res.json();
      if (!res.ok) {
        setBanner({
          message: payload.error || "Could not extract text from uploaded file.",
          variant: "error",
        });
        return;
      }

      setDocumentText(payload.text || "");
      const pageMeta = payload.page_count ? ` · ${payload.page_count} pages` : "";
      setLoadedFileLabel(`${payload.filename}${pageMeta}`);
      setStatusLabel("Document Loaded");
      setStatusVariant("idle");

      if (payload.truncated) {
        setBanner({
          message: `Extracted text exceeded ${maxChars.toLocaleString()} characters and was trimmed to fit the extraction limit.`,
          variant: "warn",
        });
      }
    } catch {
      setBanner({
        message: "Network error while extracting text from file.",
        variant: "error",
      });
    } finally {
      setIsParsingFile(false);
    }
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void parseUploadedFile(file);
    e.target.value = "";
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void parseUploadedFile(file);
  }

  async function handleExtract() {
    const trimmed = documentText.trim();
    setBanner(null);
    setValidationErrors([]);

    if (!trimmed) {
      setStatusLabel("Input Required");
      setStatusVariant("error");
      setBanner({
        message: "Upload a file, paste document text, or load a sample before extracting.",
        variant: "error",
      });
      return;
    }

    if (trimmed.length > maxChars) {
      setStatusLabel("Input Too Long");
      setStatusVariant("error");
      setBanner({
        message: `Document exceeds the maximum length of ${maxChars.toLocaleString()} characters.`,
        variant: "error",
      });
      return;
    }

    setIsExtracting(true);
    setStatusLabel("Processing...");
    setStatusVariant("loading");
    onResultChange(null);

    try {
      const res = await fetch("/api/extractor/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          document_text: trimmed,
        }),
      });
      const payload = await res.json();

      if (!res.ok) {
        setStatusLabel("Validation Failed");
        setStatusVariant("error");
        setBanner({
          message: payload.error || "Extraction failed.",
          variant: "error",
        });
        setValidationErrors(
          Array.isArray(payload.validation_errors) ? payload.validation_errors : []
        );
        return;
      }

      onResultChange(payload as ExtractionResponse);
      if (payload.retried) {
        setStatusLabel("Validated (After Retry)");
        setStatusVariant("success");
        setBanner({
          message: `Schema validation succeeded on attempt ${payload.attempts} after automatic correction.`,
          variant: "warn",
        });
      } else {
        setStatusLabel("Validation Passed");
        setStatusVariant("success");
        setBanner({
          message: "Output parsed cleanly and passed strict schema validation.",
          variant: "success",
        });
      }
    } catch {
      setStatusLabel("Connection Error");
      setStatusVariant("error");
      setBanner({
        message: "Unable to reach the server. Please try again.",
        variant: "error",
      });
    } finally {
      setIsExtracting(false);
    }
  }

  async function handleCopy() {
    if (!lastResult?.json_text) return;
    try {
      await navigator.clipboard.writeText(lastResult.json_text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setBanner({
        message: "Clipboard access failed. Select the JSON output manually.",
        variant: "warn",
      });
    }
  }

  async function handleDownload() {
    if (!lastResult?.json_text) return;
    try {
      const res = await fetch("/api/extractor/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: lastResult.category,
          json_text: lastResult.json_text,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setBanner({
          message: err.error || "Download validation failed.",
          variant: "error",
        });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `extracted_${lastResult.category}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setBanner({
        message: "Unable to download JSON file.",
        variant: "error",
      });
    }
  }

  onDownloadTriggerRef(lastResult ? handleDownload : null);

  function handleClear() {
    setDocumentText("");
    setLoadedFileLabel(null);
    onResultChange(null);
    setBanner(null);
    setValidationErrors([]);
    setStatusLabel("Ready");
    setStatusVariant("idle");
  }

  const statusColorClass =
    statusVariant === "success"
      ? "text-emerald-700"
      : statusVariant === "error"
        ? "text-red-700"
        : statusVariant === "loading"
          ? "text-blue-700"
          : "text-slate-500";

  return (
    <div className="flex-1 overflow-y-auto docu-scroll bg-slate-50 p-5 lg:p-6">
      <div className="max-w-[1380px] mx-auto space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Structured JSON Extraction
            </h2>
            <p className="mt-1 text-sm text-slate-600 max-w-2xl">
              Upload a PDF or TXT document or paste unstructured text. Every response is strictly validated against invoice or resume schemas rejecting unexpected keys.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {/* Input Panel */}
          <section
            aria-label="Document Input"
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Document Input</h3>
              <div
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                role="tablist"
                aria-label="Document Category"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={category === "invoice"}
                  onClick={() => setCategory("invoice")}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    category === "invoice"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Invoice Extraction
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={category === "resume"}
                  onClick={() => setCategory("resume")}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    category === "resume"
                      ? "bg-slate-900 text-white"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Resume Extraction
                </button>
              </div>
            </div>

            {/* File upload strip */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`rounded-lg border border-dashed px-4 py-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                isDragging
                  ? "border-blue-600 bg-blue-50/60"
                  : "border-slate-300 bg-slate-50"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {isParsingFile ? (
                  <Loader2 className="w-4 h-4 text-blue-700 animate-spin shrink-0" />
                ) : (
                  <FileUp className="w-4 h-4 text-slate-500 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-800 truncate">
                    {loadedFileLabel || "Upload PDF or TXT to extract text"}
                  </p>
                  <p className="text-xs text-slate-500">
                    Or drag and drop a file here
                  </p>
                </div>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt"
                onChange={handleFileChange}
                className="sr-only"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isParsingFile}
                className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isParsingFile ? "Reading..." : "Upload File"}
              </button>
            </div>

            {/* Sample & clear row */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => loadSample("invoice")}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Load Sample Invoice
              </button>
              <button
                type="button"
                onClick={() => loadSample("resume")}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Load Sample Resume
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Clear Text
              </button>
            </div>

            <label htmlFor="extractorTextInput" className="sr-only">
              Unstructured document text
            </label>
            <textarea
              id="extractorTextInput"
              value={documentText}
              onChange={(e) => setDocumentText(e.target.value)}
              spellCheck={false}
              placeholder={`Paste unstructured ${category} text here, upload a PDF/TXT file above, or load a sample document...`}
              className="flex-1 min-h-[340px] w-full resize-y rounded-lg border border-slate-200 bg-slate-50 p-3.5 font-mono text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span
                className={`text-xs font-mono tabular-nums ${
                  overLimit ? "text-red-700 font-semibold" : "text-slate-500"
                }`}
              >
                {charCount.toLocaleString()} / {maxChars.toLocaleString()} chars
              </span>
              <button
                type="button"
                onClick={handleExtract}
                disabled={isExtracting}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isExtracting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isExtracting ? "Extracting..." : "Extract Information"}</span>
              </button>
            </div>
          </section>

          {/* Output Panel */}
          <section
            aria-label="Validated JSON Output"
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-200">
              <div className="flex items-center gap-3">
                <h3 className="text-sm font-semibold text-slate-900">
                  Validated Output
                </h3>
                <span className={`text-xs font-semibold ${statusColorClass}`}>
                  {statusLabel}
                </span>
              </div>

              <div
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
                role="tablist"
                aria-label="Output format"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={outputTab === "json"}
                  onClick={() => setOutputTab("json")}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    outputTab === "json"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  JSON
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={outputTab === "preview"}
                  onClick={() => setOutputTab("preview")}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    outputTab === "preview"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Preview
                </button>
              </div>
            </div>

            {banner && (
              <div
                role="status"
                className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                  banner.variant === "success"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : banner.variant === "warn"
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {banner.message}
              </div>
            )}

            {outputTab === "json" ? (
              <pre
                aria-live="polite"
                className="flex-1 min-h-[380px] max-h-[540px] overflow-auto docu-scroll-dark rounded-lg bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 whitespace-pre-wrap break-words"
              >
                {lastResult ? (
                  lastResult.json_text
                ) : (
                  <span className="text-slate-400">
                    {isExtracting
                      ? "Extracting and validating structured JSON..."
                      : "Validated JSON will appear here after extraction."}
                  </span>
                )}
              </pre>
            ) : (
              <div className="flex-1 min-h-[380px] max-h-[540px] overflow-y-auto docu-scroll rounded-lg border border-slate-200 bg-white p-4">
                {lastResult ? (
                  <StructuredPreview
                    category={lastResult.category}
                    data={lastResult.data}
                  />
                ) : (
                  <p className="text-xs text-slate-500">
                    Run extraction to view the formatted invoice or resume breakdown.
                  </p>
                )}
              </div>
            )}

            {validationErrors.length > 0 && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-3.5 text-xs text-red-900"
              >
                <p className="font-semibold">Schema validation issues:</p>
                <ul className="mt-1.5 list-disc pl-4 space-y-1">
                  {validationErrors.map((issue, idx) => (
                    <li key={`${issue.field}-${idx}`}>
                      <span className="font-mono font-medium">{issue.field}</span>: {issue.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs font-mono text-slate-500">
                Filename: {lastResult?.filename ?? `extracted_${category}.json`}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!lastResult}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy JSON</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={!lastResult}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download JSON</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
