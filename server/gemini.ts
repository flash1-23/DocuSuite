import { GoogleGenAI } from "@google/genai";
import { AppConfig } from "./config.ts";

export class GeminiServiceError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, code = "API_ERROR", statusCode = 502) {
    super(message);
    this.name = "GeminiServiceError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | null = null;

/**
 * Shared server-side GoogleGenAI client using one consistent configuration.
 */
export function getGeminiClient(apiKeyOverride?: string): GoogleGenAI {
  const resolvedKey = (apiKeyOverride ?? AppConfig.getGeminiApiKey() ?? "").trim();
  if (!resolvedKey) {
    throw new GeminiServiceError(
      "Gemini API key is missing. Configure GEMINI_API_KEY in Settings > Secrets and try again.",
      "MISSING_API_KEY",
      503
    );
  }

  if (!apiKeyOverride && cachedClient && cachedKey === resolvedKey) {
    return cachedClient;
  }

  const client = new GoogleGenAI({
    apiKey: resolvedKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });

  if (!apiKeyOverride) {
    cachedClient = client;
    cachedKey = resolvedKey;
  }

  return client;
}

/**
 * Reset the cached client (useful for unit tests).
 */
export function resetGeminiClientCache(): void {
  cachedClient = null;
  cachedKey = null;
}

/**
 * Translate upstream Gemini/network errors into safe, actionable errors without leaking secrets.
 */
export function classifyGeminiError(err: unknown): GeminiServiceError {
  if (err instanceof GeminiServiceError) {
    return err;
  }

  const anyErr = err as { status?: number; code?: number | string; message?: string } | null;
  const rawMessage = typeof anyErr?.message === "string" ? anyErr.message : String(err ?? "");
  const lowerMsg = rawMessage.toLowerCase();
  const status = typeof anyErr?.status === "number" ? anyErr.status : typeof anyErr?.code === "number" ? anyErr.code : 0;

  if (
    status === 401 ||
    status === 403 ||
    ((status === 400 || status === 0) &&
      (lowerMsg.includes("api key") || lowerMsg.includes("api_key_invalid") || lowerMsg.includes("permission_denied")))
  ) {
    return new GeminiServiceError(
      "The configured Gemini API key is invalid or lacks permission for this model. Verify GEMINI_API_KEY in Settings > Secrets.",
      "INVALID_API_KEY",
      401
    );
  }

  if (status === 429 || lowerMsg.includes("rate limit") || lowerMsg.includes("resource_exhausted") || lowerMsg.includes("quota")) {
    return new GeminiServiceError(
      "Gemini API rate limit or quota was exceeded. Please wait briefly and try again.",
      "RATE_LIMIT",
      429
    );
  }

  if (
    lowerMsg.includes("enotfound") ||
    lowerMsg.includes("econnrefused") ||
    lowerMsg.includes("econnreset") ||
    lowerMsg.includes("fetch failed") ||
    lowerMsg.includes("timeout")
  ) {
    return new GeminiServiceError(
      "Unable to reach the Gemini API. Check network connectivity and try again.",
      "CONNECTION_ERROR",
      503
    );
  }

  if (status === 404 || lowerMsg.includes("not_found")) {
    return new GeminiServiceError(
      `The configured Gemini model (${AppConfig.geminiModel}) was not found or is unavailable.`,
      "MODEL_NOT_FOUND",
      404
    );
  }

  return new GeminiServiceError(
    "The Gemini API returned an error while processing this request. Please try again.",
    "API_ERROR",
    502
  );
}

/**
 * Simple retry wrapper with exponential backoff for transient 429/503 errors.
 */
export async function withTransientRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= maxRetries) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const classified = classifyGeminiError(err);
      const isRetryable = classified.code === "RATE_LIMIT" || classified.code === "CONNECTION_ERROR";
      if (!isRetryable || attempt === maxRetries) {
        throw classified;
      }
      const delayMs = 400 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      attempt += 1;
    }
  }
  throw classifyGeminiError(lastError);
}
