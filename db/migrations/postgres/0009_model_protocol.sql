ALTER TABLE ai_model_settings ADD COLUMN provider text NOT NULL DEFAULT 'anthropic'
  CHECK(provider IN ('anthropic','openai','openai-compatible','openai-responses','gemini'));
