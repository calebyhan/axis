-- What went wrong when an error screen appeared. The host only keeps server logs for a short time and
-- never sees errors in the browser.
CREATE TABLE app_errors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  source TEXT NOT NULL CHECK (source IN ('browser', 'server')),
  name TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT,
  digest TEXT,                          -- links a server error to the generic one the browser gets for it
  path TEXT NOT NULL,                   -- page only, without the query
  app_version TEXT NOT NULL,
  user_agent TEXT NOT NULL
);

CREATE INDEX idx_app_errors_user_time ON app_errors (user_id, occurred_at DESC);

ALTER TABLE app_errors ENABLE ROW LEVEL SECURITY;

CREATE POLICY "users_own_app_errors" ON app_errors
  FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

GRANT SELECT, INSERT, DELETE ON TABLE public.app_errors TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.app_errors TO service_role;

-- Stores one error and keeps only the newest 50, so a crash loop cannot fill the database.
CREATE OR REPLACE FUNCTION public.record_app_error(
  p_id UUID,
  p_occurred_at TIMESTAMPTZ,
  p_source TEXT,
  p_name TEXT,
  p_message TEXT,
  p_stack TEXT,
  p_digest TEXT,
  p_path TEXT,
  p_app_version TEXT,
  p_user_agent TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  -- The browser only gets a generic message for a server error, which is already stored in full.
  IF p_source = 'browser' AND p_digest IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.app_errors
    WHERE user_id = v_user_id AND source = 'server' AND digest = p_digest
      AND occurred_at BETWEEN p_occurred_at - INTERVAL '5 minutes' AND p_occurred_at + INTERVAL '5 minutes'
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.app_errors (id, user_id, occurred_at, source, name, message, stack, digest, path, app_version, user_agent)
  VALUES (
    p_id, v_user_id, LEAST(p_occurred_at, now()), p_source, left(p_name, 100), left(p_message, 1000), left(p_stack, 4000),
    left(p_digest, 100), left(p_path, 200), left(p_app_version, 40), left(p_user_agent, 400)
  )
  ON CONFLICT (id) DO NOTHING;

  DELETE FROM public.app_errors
  WHERE user_id = v_user_id
    AND id NOT IN (
      SELECT id FROM public.app_errors WHERE user_id = v_user_id ORDER BY occurred_at DESC, id LIMIT 50
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.record_app_error(UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_app_error(UUID, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
