import { useCallback, useEffect, useRef, useState } from "react";
import {
  Braces,
  Download,
  FolderOpen,
  Menu,
  MessageSquareText,
  X,
} from "lucide-react";
import { DocumentAssistantView } from "./components/DocumentAssistantView.tsx";
import { JsonExtractorView } from "./components/JsonExtractorView.tsx";
import type {
  ActiveModule,
  AppConfigResponse,
  ChatMessage,
  ExtractionResponse,
  IndexedDocumentSummary,
} from "./types.ts";

export default function App() {
  const [activeModule, setActiveModule] = useState<ActiveModule>("assistant");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);

  const [config, setConfig] = useState<AppConfigResponse | null>(null);
  const [documents, setDocuments] = useState<IndexedDocumentSummary[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lastExtraction, setLastExtraction] = useState<ExtractionResponse | null>(null);
  const downloadActionRef = useRef<(() => Promise<void>) | null>(null);

  const refreshDocuments = useCallback(async () => {
    try {
      const res = await fetch("/api/rag/documents");
      if (!res.ok) return;
      const payload = await res.json();
      setDocuments(Array.isArray(payload.documents) ? payload.documents : []);
      setTotalChunks(Number(payload.total_chunks ?? 0));
    } catch {
      // Initial fetch failure is handled gracefully by empty state
    }
  }, []);

  useEffect(() => {
    async function boot() {
      try {
        const res = await fetch("/api/config");
        if (res.ok) {
          const data = (await res.json()) as AppConfigResponse;
          setConfig(data);
        }
      } catch {
        // Fallback defaults remain active in views
      }
      await refreshDocuments();
    }
    void boot();
  }, [refreshDocuments]);

  const handleLibraryChange = useCallback(
    (docs: IndexedDocumentSummary[], chunks: number) => {
      setDocuments(docs);
      setTotalChunks(chunks);
    },
    []
  );

  const handleNavSelect = (mod: ActiveModule) => {
    setActiveModule(mod);
    setSidebarOpen(false);
  };

  const navContent = (
    <div className="flex flex-col h-full bg-white">
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 shrink-0">
        <span className="font-display text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          DocuSuite
        </span>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
          aria-label="Close navigation"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav aria-label="Workspace modules" className="p-3 space-y-1 flex-1">
        <button
          type="button"
          onClick={() => handleNavSelect("assistant")}
          className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
            activeModule === "assistant"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <MessageSquareText className="w-4 h-4 shrink-0" />
          <span>Document Assistant</span>
        </button>

        <button
          type="button"
          onClick={() => handleNavSelect("extractor")}
          className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
            activeModule === "extractor"
              ? "bg-slate-900 text-white"
              : "text-slate-700 hover:bg-slate-100 hover:text-slate-900"
          }`}
        >
          <Braces className="w-4 h-4 shrink-0" />
          <span>JSON Extractor</span>
        </button>

        <div className="pt-5 mt-5 border-t border-slate-200 px-3 space-y-3">
          <p className="text-xs font-semibold text-slate-500">Workspace Summary</p>
          <dl className="space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Indexed Docs</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {documents.length}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Vector Chunks</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {totalChunks}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Last Export</dt>
              <dd className="font-mono text-slate-700 truncate max-w-[115px]">
                {lastExtraction ? lastExtraction.category : "—"}
              </dd>
            </div>
          </dl>
        </div>
      </nav>
    </div>
  );

  return (
    <div className="h-screen w-full flex overflow-hidden bg-slate-50 text-slate-900">
      {/* Persistent desktop navigation sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 border-r border-slate-200 bg-white">
        {navContent}
      </aside>

      {/* Mobile navigation drawer */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="absolute inset-0 bg-slate-900/40"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full border-r border-slate-200 bg-white shadow-xl">
            {navContent}
          </aside>
        </div>
      )}

      {/* Main application column */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {/* Clean single-row top bar */}
        <header className="h-14 px-4 lg:px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline whitespace-nowrap">
                Workspace
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-semibold text-slate-900 truncate whitespace-nowrap">
                {activeModule === "assistant"
                  ? "Document Assistant"
                  : "JSON Extractor"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {activeModule === "assistant" ? (
              <>
                <button
                  type="button"
                  onClick={() => setMobileLibraryOpen(true)}
                  className="xl:hidden inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Library ({documents.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  disabled={messages.length === 0}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Clear Chat
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  if (downloadActionRef.current) void downloadActionRef.current();
                }}
                disabled={!lastExtraction}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download JSON</span>
              </button>
            )}
          </div>
        </header>

        {/* Configuration notice if GEMINI_API_KEY is missing */}
        {config && !config.hasApiKey && (
          <div className="px-5 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 shrink-0">
            GEMINI_API_KEY is not configured yet. Add it in <strong>Settings &gt; Secrets</strong> to enable embeddings, RAG Q&amp;A, and structured extraction.
          </div>
        )}

        {/* Active module viewport */}
        {activeModule === "assistant" ? (
          <DocumentAssistantView
            config={config}
            documents={documents}
            totalChunks={totalChunks}
            messages={messages}
            onMessagesChange={setMessages}
            onLibraryChange={handleLibraryChange}
            showLibraryMobile={mobileLibraryOpen}
            onCloseLibraryMobile={() => setMobileLibraryOpen(false)}
          />
        ) : (
          <JsonExtractorView
            config={config}
            lastResult={lastExtraction}
            onResultChange={setLastExtraction}
            onDownloadTriggerRef={(fn) => {
              downloadActionRef.current = fn;
            }}
          />
        )}
      </div>
    </div>
  );
}
