export const MODEL_PROTOCOLS = ["anthropic", "openai", "openai-compatible", "openai-responses", "gemini"] as const;
export type ModelProtocol = typeof MODEL_PROTOCOLS[number];
export const MODEL_PROTOCOL_LABELS: Record<ModelProtocol, string> = {
  anthropic: "Anthropic Messages",
  openai: "OpenAI Chat Completions",
  "openai-compatible": "OpenAI 兼容接口（Chat Completions）",
  "openai-responses": "OpenAI Responses",
  gemini: "Google Gemini",
};
export const DEFAULT_BASE_URLS: Record<ModelProtocol, string> = {
  anthropic: "https://api.anthropic.com",
  openai: "https://api.openai.com/v1",
  "openai-compatible": "https://api.openai.com/v1",
  "openai-responses": "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
};
