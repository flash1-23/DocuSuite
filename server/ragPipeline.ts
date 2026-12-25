import { AppConfig } from "./config.ts";
import type { EmbeddingService } from "./embeddings.ts";
import { classifyGeminiError, getGeminiClient, withTransientRetry } from "./gemini.ts";
import { validateQuestion } from "./helpers.ts";
import type { PersistentVectorStore, RetrievedChunk } from "./vectorStore.ts";

export const RAG_SYSTEM_INSTRUCTION = `You are DocuMind AI, a precise, evidence-based document question-answering assistant.

Follow these strict instructions:
1. Answer ONLY using the retrieved document context provided to you.
2. Do NOT invent facts, statistics, or external information not present in the context.
3. If the answer is not available in the uploaded documents, respond EXACTLY with:
"${AppConfig.notFoundMessage}"
4. Never pretend unsupported information appears in a document.
5. Clearly distinguish between information explicitly stated in the documents and any uncertainty or partial coverage.
6. Cite source filenames and page numbers whenever available (e.g., report.pdf, p. 4).`;

export class RAGPipelineError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "RAGPipelineError";
    this.statusCode = statusCode;
  }
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export interface RAGResponse {
  answer: string;
  sources: RetrievedChunk[];
  not_found: boolean;
}

export interface InteractionsClientLike {
  interactions: {
    create(params: {
      model: string;
      input: string;
      system_instruction?: string;
      store?: boolean;
      response_format?: {
        type: "text";
        mime_type: "application/json";
        schema?: Record<string, unknown>;
      };
    }): Promise<{ output_text?: string }>;
  };
}

export class RAGPipeline {
  private readonly embeddingService: EmbeddingService;
  private readonly vectorStore: PersistentVectorStore;
  public readonly modelName: string;
  private readonly clientOverride?: InteractionsClientLike;

  constructor(options: {
    embeddingService: EmbeddingService;
    vectorStore: PersistentVectorStore;
    modelName?: string;
    clientOverride?: InteractionsClientLike;
  }) {
    this.embeddingService = options.embeddingService;
    this.vectorStore = options.vectorStore;
    this.modelName = options.modelName ?? AppConfig.geminiModel;
    this.clientOverride = options.clientOverride;
  }

  private getClient(): InteractionsClientLike {
    if (this.clientOverride) return this.clientOverride;
    return getGeminiClient() as unknown as InteractionsClientLike;
  }

  buildPrompt(
    question: string,
    contexts: readonly RetrievedChunk[],
    chatHistory?: readonly ChatTurn[]
  ): string {
    const formattedBlocks = contexts.map((chunk, idx) => {
      const pageLabel = chunk.page !== null ? ` | Page ${chunk.page}` : "";
      return `[Source ${idx + 1}: ${chunk.filename}${pageLabel} | Chunk ${chunk.chunk_index + 1} | Similarity ${chunk.score.toFixed(3)}]\n${chunk.text}`;
    });

    const parts: string[] = [];

    if (chatHistory && chatHistory.length > 0) {
      const recent = chatHistory.slice(-6);
      const historyLines: string[] = [];
      for (const msg of recent) {
        const content = (msg.content || "").trim();
        if (!content) continue;
        const label = msg.role === "user" ? "User" : "Assistant";
        historyLines.push(`${label}: ${content}`);
      }
      if (historyLines.length > 0) {
        parts.push(`Recent Conversation:\n${historyLines.join("\n")}`);
      }
    }

    parts.push(`Retrieved Document Context:\n${formattedBlocks.join("\n\n---\n\n")}`);
    parts.push(`User Question:\n${question.trim()}`);
    parts.push(
      "Provide a clear, concise answer strictly based on the Retrieved Document Context above."
    );
    return parts.join("\n\n");
  }

  async retrieve(
    question: string,
    topK: number = AppConfig.defaultTopK,
    documentId?: string
  ): Promise<RetrievedChunk[]> {
    const queryVector = await this.embeddingService.embedQuery(question);
    return this.vectorStore.similaritySearch(queryVector, topK, documentId);
  }

  async answerQuestion(options: {
    question: string;
    topK?: number;
    chatHistory?: readonly ChatTurn[];
    documentId?: string;
  }): Promise<RAGResponse> {
    const check = validateQuestion(options.question);
    if (!check.valid) {
      throw new RAGPipelineError(check.error, 400);
    }

    if (this.vectorStore.countChunks() === 0) {
      throw new RAGPipelineError(
        "No documents are indexed yet. Upload at least one PDF or TXT file first.",
        400
      );
    }

    const topK = Math.min(Math.max(Math.floor(options.topK ?? AppConfig.defaultTopK), 1), 8);
    const retrieved = await this.retrieve(check.cleaned, topK, options.documentId);
    if (retrieved.length === 0) {
      return {
        answer: AppConfig.notFoundMessage,
        sources: [],
        not_found: true,
      };
    }

    const client = this.getClient();
    const prompt = this.buildPrompt(check.cleaned, retrieved, options.chatHistory);

    let interaction;
    try {
      interaction = await withTransientRetry(() =>
        client.interactions.create({
          model: this.modelName,
          input: prompt,
          system_instruction: RAG_SYSTEM_INSTRUCTION,
          store: false,
        })
      );
    } catch (err) {
      const classified = classifyGeminiError(err);
      throw new RAGPipelineError(classified.message, classified.statusCode);
    }

    const answerText = (interaction.output_text ?? "").trim();
    if (!answerText) {
      throw new RAGPipelineError("Gemini returned an empty response. Please try again.", 502);
    }

    const notFound = answerText.toLowerCase().includes(AppConfig.notFoundMessage.toLowerCase());
    return {
      answer: answerText,
      sources: retrieved,
      not_found: notFound,
    };
  }
}
