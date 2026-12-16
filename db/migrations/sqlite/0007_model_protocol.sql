ALTER TABLE ai_model_settings ADD COLUMN provider TEXT NOT NULL DEFAULT 'anthropic'
  CHECK(provider IN ('anthropic','openai','openai-compatible','openai-responses','gemini'));
