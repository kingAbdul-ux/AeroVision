CREATE TABLE IF NOT EXISTS public.aerovision_dashboard_state (
  user_id text PRIMARY KEY DEFAULT (auth.user_id()),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.aerovision_dashboard_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY aerovision_dashboard_state_owner
  ON public.aerovision_dashboard_state
  FOR ALL
  TO authenticated
  USING (user_id = auth.user_id())
  WITH CHECK (user_id = auth.user_id());

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON public.aerovision_dashboard_state
  TO authenticated;
