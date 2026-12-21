-- Keep the 1.1.x hk_items wire schema intact. Only the signed-in writer can append.
CREATE TABLE IF NOT EXISTS public.hk_item_events (
  id uuid PRIMARY KEY,
  household_id uuid NOT NULL REFERENCES public.hk_households(id),
  item_id uuid NOT NULL REFERENCES public.hk_items(id),
  actor_id uuid NOT NULL DEFAULT auth.uid(),
  updated_at bigint NOT NULL,
  kind smallint NOT NULL CHECK(kind IN (0,1)),
  body text NOT NULL CHECK(jsonb_typeof(body::jsonb)='object'),
  revision bigint NOT NULL DEFAULT nextval('hk_private.revision')
);
CREATE INDEX IF NOT EXISTS hk_events_cursor ON public.hk_item_events(household_id,revision);
CREATE INDEX IF NOT EXISTS hk_events_item ON public.hk_item_events(item_id);
ALTER TABLE public.hk_item_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hk_item_events FROM PUBLIC,anon,authenticated;
GRANT SELECT,DELETE ON public.hk_item_events TO authenticated;
GRANT INSERT(id,household_id,item_id,updated_at,kind,body) ON public.hk_item_events TO authenticated;
DROP POLICY IF EXISTS hk_events_read ON public.hk_item_events;
DROP POLICY IF EXISTS hk_events_append ON public.hk_item_events;
DROP POLICY IF EXISTS hk_events_purge ON public.hk_item_events;
CREATE POLICY hk_events_read ON public.hk_item_events FOR SELECT TO authenticated
  USING (hk_private.access(household_id));
CREATE POLICY hk_events_append ON public.hk_item_events FOR INSERT TO authenticated
  WITH CHECK (actor_id=(SELECT auth.uid()) AND hk_private.access(household_id,true)
    AND EXISTS (SELECT FROM public.hk_items i WHERE i.id=hk_item_events.item_id
      AND i.household_id=hk_item_events.household_id AND NOT (i.deleted=1 AND i.name='')));
CREATE POLICY hk_events_purge ON public.hk_item_events FOR DELETE TO authenticated
  USING (hk_private.access(household_id,true) AND EXISTS (
    SELECT FROM public.hk_items i WHERE i.id=hk_item_events.item_id AND i.household_id=hk_item_events.household_id
    AND i.deleted=1 AND i.name=''));
CREATE OR REPLACE FUNCTION hk_private.forget_events() RETURNS trigger LANGUAGE plpgsql
  SECURITY INVOKER SET search_path='' AS $$
BEGIN
  DELETE FROM public.hk_item_events WHERE item_id=NEW.id AND household_id=NEW.household_id;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION hk_private.forget_events() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS hk_item_forget_events ON public.hk_items;
CREATE TRIGGER hk_item_forget_events AFTER UPDATE ON public.hk_items FOR EACH ROW
  WHEN (NEW.deleted=1 AND NEW.name='') EXECUTE FUNCTION hk_private.forget_events();
