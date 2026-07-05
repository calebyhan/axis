-- Personal access tokens for the public read-only API (v1)
CREATE TABLE access_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  token_prefix TEXT NOT NULL,           -- e.g. "axis_pat_9f3a2b1c" — safe to display/log
  token_hash TEXT NOT NULL,             -- sha256 hex of the full raw token
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  rl_window_started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  rl_request_count INT NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX idx_access_tokens_hash ON access_tokens (token_hash);
CREATE INDEX idx_access_tokens_user ON access_tokens (user_id) WHERE revoked_at IS NULL;

ALTER TABLE access_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_own_access_tokens" ON access_tokens
  FOR ALL USING (user_id = auth.uid());

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.access_tokens TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.access_tokens TO authenticated;

-- Atomic rate-limit check+increment (avoids read-then-write race)
CREATE OR REPLACE FUNCTION bump_token_rate_limit(p_token_id UUID, p_window_seconds INT, p_max_requests INT)
RETURNS BOOLEAN AS $$
DECLARE
  v_window_started TIMESTAMPTZ;
  v_count INT;
BEGIN
  SELECT rl_window_started_at, rl_request_count INTO v_window_started, v_count
  FROM access_tokens WHERE id = p_token_id FOR UPDATE;

  IF now() - v_window_started > (p_window_seconds || ' seconds')::INTERVAL THEN
    UPDATE access_tokens SET rl_window_started_at = now(), rl_request_count = 1 WHERE id = p_token_id;
    RETURN true;
  ELSIF v_count >= p_max_requests THEN
    RETURN false;
  ELSE
    UPDATE access_tokens SET rl_request_count = rl_request_count + 1 WHERE id = p_token_id;
    RETURN true;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

GRANT EXECUTE ON FUNCTION bump_token_rate_limit(UUID, INT, INT) TO service_role;
