ALTER TABLE profiles
  ADD COLUMN IF NOT EXISTS gemini_api_key TEXT;
