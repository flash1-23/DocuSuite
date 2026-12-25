import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import ReactMarkdown from "react-markdown";
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Loader2,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import {
  formatBytes,
  type AppConfigResponse,
  type ChatMessage,
  type IndexedDocumentSummary,
  type RetrievedChunk,
  type UploadFileResult,
} from "../types.ts";

interface DocumentAssistantViewProps {
  config: AppConfigResponse | null;
  documents: IndexedDocumentSummary[];
  totalChunks: number;
  messages: ChatMessage[];
  onMessagesChange: (next: ChatMessage[]) => void;
  onLibraryChange: (docs: IndexedDocumentSummary[], chunks: number) => void;
  showLibraryMobile: boolean;
  onCloseLibraryMobile: () => void;
}

function SourceReferences({ sources }: { sources: RetrievedChunk[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!sources || sources.length === 0) return null;

  return (
    <div className="mt-3 pt-2.5 border-t border-slate-200">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
        aria-expanded={expanded}
      >
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5" />
        )}
        <span>Source References ({sources.length})</span>
      </button>

      {expanded && (
        <div className="mt-2.5 space-y-2">
          {sources.map((src, idx) => (
            <div
              key={src.chunk_id}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 font-medium">
                <span className="text-slate-900">
                  {idx + 1}. {src.filename}
                </span>
                {src.page !== null && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Page {src.page}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Chunk {src.chunk_index + 1}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Similarity {src.score.toFixed(3)}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                {src.text}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DocumentAssistantView({
  config,
  documents,
  totalChunks,
  messages,
  onMessagesChange,
  onLibraryChange,
  showLibraryMobile,
  onCloseLibraryMobile,
}: DocumentAssistantViewProps) {
  const [question, setQuestion] = useState("");
  const [isAsking, setIsAsking] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState<string>("");

  // Upload & indexing state
  const [stagedFiles, setStagedFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isIndexing, setIsIndexing] = useState(false);
  const [uploadResults, setUploadResults] = useState<UploadFileResult[]>([]);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Retrieval settings
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [topK, setTopK] = useState(config?.defaults.topK ?? 4);
  const [chunkSize, setChunkSize] = useState(config?.defaults.chunkSize ?? 1000);
  const [chunkOverlap, setChunkOverlap] = useState(config?.defaults.chunkOverlap ?? 200);

  // Direct semantic search mode
  const [panelMode, setPanelMode] = useState<"qa" | "search">("qa");
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<RetrievedChunk[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (config) {
      setTopK(config.defaults.topK);
      setChunkSize(config.defaults.chunkSize);
      setChunkOverlap(config.defaults.chunkOverlap);
    }
  }, [config]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isAsking]);

  useEffect(() => {
    if (selectedDocId && !documents.some((d) => d.document_id === selectedDocId)) {
      setSelectedDocId("");
    }
  }, [documents, selectedDocId]);

  const overlapInvalid = chunkOverlap >= chunkSize;
  const maxFileSizeMb = config?.defaults.maxFileSizeMb ?? 15;

  function addFiles(fileList: FileList | null) {
    if (!fileList) return;
    setLibraryError(null);
    const incoming = Array.from(fileList);
    const valid: File[] = [];
    const rejected: string[] = [];

    for (const file of incoming) {
      const lower = file.name.toLowerCase();
      if (!lower.endsWith(".pdf") && !lower.endsWith(".txt")) {
        rejected.push(`${file.name} (only PDF and TXT supported)`);
        continue;
      }
      if (file.size === 0) {
        rejected.push(`${file.name} (empty file)`);
        continue;
      }
      if (file.size > maxFileSizeMb * 1024 * 1024) {
        rejected.push(`${file.name} (exceeds ${maxFileSizeMb} MB)`);
        continue;
      }
      valid.push(file);
    }

    if (rejected.length > 0) {
      setLibraryError(`Skipped: ${rejected.join(", ")}`);
    }

    if (valid.length > 0) {
      setStagedFiles((prev) => {
        const keys = new Set(prev.map((f) => `${f.name}:${f.size}`));
        const merged = [...prev];
        for (const f of valid) {
          const key = `${f.name}:${f.size}`;
          if (!keys.has(key)) {
            merged.push(f);
            keys.add(key);
          }
        }
        return merged;
      });
    }
  }

  function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    addFiles(e.target.files);
    e.target.value = "";
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    addFiles(e.dataTransfer.files);
  }

  async function handleIndexFiles() {
    if (stagedFiles.length === 0 || overlapInvalid) return;
    setIsIndexing(true);
    setLibraryError(null);
    setUploadResults([]);

    try {
      const formData = new FormData();
      for (const file of stagedFiles) {
        formData.append("files", file);
      }
      formData.append("chunk_size", String(chunkSize));
      formData.append("chunk_overlap", String(chunkOverlap));

      const res = await fetch("/api/rag/documents", {
        method: "POST",
        body: formData,
      });
      const payload = await res.json();

      if (Array.isArray(payload.results)) {
        setUploadResults(payload.results);
      }
      if (Array.isArray(payload.documents)) {
        onLibraryChange(payload.documents, Number(payload.total_chunks ?? 0));
      }

      if (!res.ok && !Array.isArray(payload.results)) {
        setLibraryError(payload.error || "Failed to index uploaded documents.");
      } else {
        setStagedFiles([]);
      }
    } catch {
      setLibraryError("Network error while uploading documents.");
    } finally {
      setIsIndexing(false);
    }
  }

  async function handleDeleteDocument(documentId: string) {
    setDeletingId(documentId);
    setLibraryError(null);
    try {
      const res = await fetch(`/api/rag/documents/${encodeURIComponent(documentId)}`, {
        method: "DELETE",
      });
      const payload = await res.json();
      if (!res.ok) {
        setLibraryError(payload.error || "Failed to remove document.");
        return;
      }
      onLibraryChange(payload.documents ?? [], Number(payload.total_chunks ?? 0));
    } catch {
      setLibraryError("Network error while removing document.");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleClearAll() {
    setIsClearingAll(true);
    setLibraryError(null);
    try {
      const res = await fetch("/api/rag/documents", { method: "DELETE" });
      const payload = await res.json();
      if (!res.ok) {
        setLibraryError(payload.error || "Failed to clear documents.");
        return;
      }
      onLibraryChange([], 0);
      setUploadResults([]);
      setConfirmClearAll(false);
    } catch {
      setLibraryError("Network error while clearing documents.");
    } finally {
      setIsClearingAll(false);
    }
  }

  async function handleAskSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = question.trim();
    if (!trimmed || isAsking) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      content: trimmed,
    };

    const nextMessages = [...messages, userMsg];
    onMessagesChange(nextMessages);
    setQuestion("");
    setIsAsking(true);

    try {
      const historyPayload = messages
        .filter((m) => !m.isError)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      const res = await fetch("/api/rag/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmed,
          top_k: topK,
          document_id: selectedDocId || undefined,
          chat_history: historyPayload,
        }),
      });
      const payload = await res.json();

      if (!res.ok) {
        onMessagesChange([
          ...nextMessages,
          {
            id: `a_${Date.now()}`,
            role: "assistant",
            content: payload.error || "Unable to answer question.",
            isError: true,
          },
        ]);
        return;
      }

      onMessagesChange([
        ...nextMessages,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: payload.answer,
          sources: Array.isArray(payload.sources) ? payload.sources : [],
          notFound: Boolean(payload.not_found),
        },
      ]);
    } catch {
      onMessagesChange([
        ...nextMessages,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: "Network error while contacting the server. Please try again.",
          isError: true,
        },
      ]);
    } finally {
      setIsAsking(false);
    }
  }

  async function handleSemanticSearch(e: FormEvent) {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    if (!trimmed || isSearching) return;
    setIsSearching(true);
    setSearchError(null);

    try {
      const res = await fetch("/api/rag/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          top_k: topK,
          document_id: selectedDocId || undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        setSearchError(payload.error || "Semantic search failed.");
        setSearchResults(null);
        return;
      }
      setSearchResults(Array.isArray(payload.results) ? payload.results : []);
    } catch {
      setSearchError("Network error while searching indexed documents.");
    } finally {
      setIsSearching(false);
    }
  }

  const libraryPanelContent = (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Document Library</h2>
          <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            {documents.length} {documents.length === 1 ? "doc" : "docs"} · {totalChunks} chunks
          </p>
        </div>
        {showLibraryMobile && (
          <button
            type="button"
            onClick={onCloseLibraryMobile}
            className="xl:hidden text-xs font-medium text-slate-600 hover:text-slate-900 px-2 py-1"
          >
            Close
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto docu-scroll p-5 space-y-5">
        {/* Upload dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-4 text-center transition-colors ${
            isDragging
              ? "border-blue-600 bg-blue-50/60"
              : "border-slate-300 bg-slate-50 hover:border-slate-400"
          }`}
        >
          <Upload className="w-5 h-5 text-slate-500 mx-auto" />
          <p className="mt-2 text-xs font-medium text-slate-800">
            Drop PDF or TXT files here
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            Up to {maxFileSizeMb} MB each · duplicates skipped
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.txt"
            multiple
            onChange={handleFileSelect}
            className="sr-only"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-3 inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer"
          >
            Choose Files
          </button>
        </div>

        {/* Staged files */}
        {stagedFiles.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700">
              Ready to index ({stagedFiles.length})
            </p>
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {stagedFiles.map((file, idx) => (
                <li
                  key={`${file.name}-${file.size}`}
                  className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 truncate">{file.name}</p>
                    <p className="text-slate-500 font-mono tabular-nums">
                      {formatBytes(file.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setStagedFiles((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-slate-400 hover:text-slate-700 shrink-0 px-1 py-0.5 cursor-pointer"
                    aria-label={`Remove ${file.name} from queue`}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={handleIndexFiles}
              disabled={isIndexing || overlapInvalid}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {isIndexing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isIndexing ? "Processing & Embedding..." : "Process & Index Documents"}</span>
            </button>
          </div>
        )}

        {/* Library error message */}
        {libraryError && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
          >
            {libraryError}
          </div>
        )}

        {/* Upload results summary */}
        {uploadResults.length > 0 && (
          <div className="space-y-1.5">
            {uploadResults.map((res, idx) => (
              <div
                key={`${res.filename}-${idx}`}
                className={`rounded-lg border px-3 py-2 text-xs ${
                  res.status === "indexed"
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : res.status === "duplicate"
                      ? "border-amber-200 bg-amber-50 text-amber-800"
                      : "border-red-200 bg-red-50 text-red-800"
                }`}
              >
                {res.message}
              </div>
            ))}
          </div>
        )}

        {/* Indexed documents list */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-700">Indexed Files</h3>
            {documents.length > 0 && !confirmClearAll && (
              <button
                type="button"
                onClick={() => setConfirmClearAll(true)}
                className="text-xs font-medium text-slate-500 hover:text-red-700 transition-colors cursor-pointer"
              >
                Clear All
              </button>
            )}
          </div>

          {confirmClearAll && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 space-y-2">
              <p className="text-xs text-red-900">
                Remove all {documents.length} indexed documents and {totalChunks} chunks?
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearAll}
                  disabled={isClearingAll}
                  className="rounded-md bg-red-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50 cursor-pointer"
                >
                  {isClearingAll ? "Clearing..." : "Confirm Clear"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {documents.length === 0 ? (
            <p className="text-xs text-slate-500 leading-relaxed py-2">
              No documents indexed yet. Upload PDF or TXT files above to build your searchable knowledge base.
            </p>
          ) : (
            <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
              {documents.map((doc) => (
                <li
                  key={doc.document_id}
                  className="px-3 py-2.5 flex items-start justify-between gap-2 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <p className="text-xs font-medium text-slate-900 truncate">
                        {doc.filename}
                      </p>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums pl-5">
                      {doc.file_type.toUpperCase()} · {doc.chunk_count} chunks ·{" "}
                      {formatBytes(doc.file_size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteDocument(doc.document_id)}
                    disabled={deletingId === doc.document_id}
                    className="p-1 text-slate-400 hover:text-red-700 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
                    aria-label={`Remove ${doc.filename}`}
                    title={`Remove ${doc.filename}`}
                  >
                    {deletingId === doc.document_id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Retrieval settings */}
        <div className="border-t border-slate-200 pt-4">
          <button
            type="button"
            onClick={() => setSettingsOpen((prev) => !prev)}
            className="flex w-full items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer"
            aria-expanded={settingsOpen}
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Retrieval Settings
            </span>
            {settingsOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {settingsOpen && (
            <div className="mt-3 space-y-3.5 text-xs">
              <div>
                <div className="flex justify-between mb-1">
                  <label htmlFor="topKInput" className="text-slate-600">
                    Top-K retrieved chunks
                  </label>
                  <span className="font-mono font-medium text-slate-900 tabular-nums">
                    {topK}
                  </span>
                </div>
                <input
                  id="topKInput"
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={topK}
                  onChange={(e) => setTopK(Number(e.target.value))}
                  className="w-full accent-blue-700"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="chunkSizeInput" className="block text-slate-600 mb-1">
                    Chunk size
                  </label>
                  <input
                    id="chunkSizeInput"
                    type="number"
                    min={300}
                    max={3000}
                    step={100}
                    value={chunkSize}
                    onChange={(e) => setChunkSize(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="chunkOverlapInput" className="block text-slate-600 mb-1">
                    Overlap
                  </label>
                  <input
                    id="chunkOverlapInput"
                    type="number"
                    min={0}
                    max={600}
                    step={50}
                    value={chunkOverlap}
                    onChange={(e) => setChunkOverlap(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              {overlapInvalid && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5">
                  Chunk overlap must be smaller than chunk size.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex flex-1 min-h-0 relative">
      {/* Main QA & Semantic Search Column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50">
        {/* Workspace Toolbar */}
        <div className="px-5 py-3 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div
            className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            role="tablist"
            aria-label="Assistant mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={panelMode === "qa"}
              onClick={() => setPanelMode("qa")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                panelMode === "qa"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              RAG Q&amp;A
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={panelMode === "search"}
              onClick={() => setPanelMode("search")}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                panelMode === "search"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Semantic Search
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="docScope" className="text-xs text-slate-500 whitespace-nowrap">
              Scope
            </label>
            <select
              id="docScope"
              value={selectedDocId}
              onChange={(e) => setSelectedDocId(e.target.value)}
              className="max-w-[210px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="">All indexed documents</option>
              {documents.map((doc) => (
                <option key={doc.document_id} value={doc.document_id}>
                  {doc.filename}
                </option>
              ))}
            </select>
          </div>
        </div>

        {panelMode === "qa" ? (
          <>
            {/* Chat viewport */}
            <div className="flex-1 overflow-y-auto docu-scroll px-5 py-6">
              <div className="max-w-3xl mx-auto space-y-5">
                {messages.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
                    <h2 className="text-lg font-semibold text-slate-900">
                      Ask grounded questions about your documents
                    </h2>
                    <p className="mt-2 text-sm text-slate-600 max-w-lg mx-auto leading-relaxed">
                      Upload PDF or TXT files in the Document Library, index them into semantic vectors, and ask questions with verifiable source citations.
                    </p>
                    <p className="mt-4 text-xs text-slate-500 font-mono tabular-nums">
                      {documents.length} indexed {documents.length === 1 ? "document" : "documents"} · {totalChunks} searchable chunks · Top-{topK} retrieval
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
                    >
                      {msg.role === "user" ? (
                        <div className="max-w-[85%] rounded-xl bg-slate-900 px-4 py-3 text-sm text-white leading-relaxed whitespace-pre-wrap">
                          {msg.content}
                        </div>
                      ) : (
                        <div
                          className={`w-full max-w-[92%] rounded-xl border px-5 py-4 ${
                            msg.isError
                              ? "border-red-200 bg-red-50 text-red-900"
                              : "border-slate-200 bg-white text-slate-800"
                          }`}
                        >
                          <div className="prose prose-sm prose-slate max-w-none leading-relaxed break-words">
                            <ReactMarkdown>{msg.content}</ReactMarkdown>
                          </div>
                          {msg.sources && msg.sources.length > 0 && (
                            <SourceReferences sources={msg.sources} />
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}

                {isAsking && (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
                      <span>Searching vector index and generating grounded answer...</span>
                    </div>
                  </div>
                )}

                <div ref={chatEndRef} />
              </div>
            </div>

            {/* Chat input bar */}
            <form
              onSubmit={handleAskSubmit}
              className="px-5 py-4 bg-white border-t border-slate-200 shrink-0"
            >
              <div className="max-w-3xl mx-auto flex items-center gap-2.5">
                <label htmlFor="ragQuestionInput" className="sr-only">
                  Ask a question about your uploaded documents
                </label>
                <input
                  id="ragQuestionInput"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask a question about your uploaded documents..."
                  maxLength={2000}
                  disabled={isAsking}
                  className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isAsking || !question.trim()}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>Ask</span>
                </button>
              </div>
            </form>
          </>
        ) : (
          /* Direct Semantic Search View */
          <div className="flex-1 overflow-y-auto docu-scroll px-5 py-6">
            <div className="max-w-3xl mx-auto space-y-5">
              <form
                onSubmit={handleSemanticSearch}
                className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
              >
                <label htmlFor="semanticSearchInput" className="block text-sm font-semibold text-slate-900">
                  Direct Vector Similarity Search
                </label>
                <p className="text-xs text-slate-600">
                  Retrieve the top-{topK} closest document chunks using cosine similarity over normalized embeddings.
                </p>
                <div className="flex gap-2.5 pt-1">
                  <input
                    id="semanticSearchInput"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search concepts, clauses, policies, or topics..."
                    className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="submit"
                    disabled={isSearching || !searchQuery.trim()}
                    className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isSearching ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                    <span>Search</span>
                  </button>
                </div>
              </form>

              {searchError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800"
                >
                  {searchError}
                </div>
              )}

              {searchResults !== null && (
                <div className="space-y-3">
                  <p className="text-xs font-medium text-slate-600 font-mono tabular-nums">
                    {searchResults.length} matching {searchResults.length === 1 ? "chunk" : "chunks"}
                  </p>
                  {searchResults.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                      No matching chunks found. Upload and index documents first.
                    </div>
                  ) : (
                    searchResults.map((chunk, idx) => (
                      <div
                        key={chunk.chunk_id}
                        className="rounded-xl border border-slate-200 bg-white p-4 space-y-2"
                      >
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                          <span className="font-semibold text-slate-900">
                            {idx + 1}. {chunk.filename}
                          </span>
                          {chunk.page !== null && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">Page {chunk.page}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            Chunk {chunk.chunk_index + 1}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono font-medium text-blue-700 tabular-nums">
                            Similarity {chunk.score.toFixed(3)}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                          {chunk.text}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Desktop right library sidebar */}
      <aside className="hidden xl:block w-80 shrink-0 bg-white border-l border-slate-200">
        {libraryPanelContent}
      </aside>

      {/* Mobile/Tablet overlay drawer for Document Library */}
      {showLibraryMobile && (
        <div className="xl:hidden fixed inset-0 z-40 flex justify-end">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={onCloseLibraryMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-80 max-w-full bg-white h-full border-l border-slate-200 shadow-xl">
            {libraryPanelContent}
          </aside>
        </div>
      )}
    </div>
  );
}
