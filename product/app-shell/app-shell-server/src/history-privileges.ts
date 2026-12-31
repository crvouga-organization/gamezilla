import sql from '@platform/sql-shared/sql';

export const redactionShape = sql`
CREATE OR REPLACE FUNCTION delivery_api.redacted(before_value jsonb, after_value jsonb, field text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $shape$
DECLARE item record;
BEGIN
  IF before_value IS NOT DISTINCT FROM after_value THEN RETURN true; END IF;
  IF before_value IS NULL OR after_value IS NULL OR jsonb_typeof(before_value) <> jsonb_typeof(after_value)
    THEN RETURN false; END IF;
  CASE jsonb_typeof(before_value)
    WHEN 'string' THEN RETURN after_value='"deleted"'::jsonb AND field IN
      ('creator','person','drawOfferedBy','tournamentSeats','drawAcceptedBy','undoApprovals','declinedOffers');
    WHEN 'object' THEN
      IF EXISTS (SELECT 1 FROM jsonb_object_keys(after_value) k WHERE NOT before_value ? k)
        THEN RETURN false; END IF;
      FOR item IN SELECT * FROM jsonb_each(before_value) LOOP
        IF NOT delivery_api.redacted(item.value, after_value->item.key, item.key) THEN RETURN false; END IF;
      END LOOP;
    WHEN 'array' THEN
      IF jsonb_array_length(before_value)<>jsonb_array_length(after_value) THEN RETURN false; END IF;
      FOR item IN SELECT * FROM jsonb_array_elements(before_value) WITH ORDINALITY LOOP
        IF NOT delivery_api.redacted(item.value,after_value->(item.ordinality::int-1),field) THEN RETURN false; END IF;
      END LOOP;
    ELSE RETURN false;
  END CASE;
  RETURN true;
END $shape$`;

export const redactHistory = sql`
CREATE OR REPLACE FUNCTION delivery_api.redact_history() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $privacy$
DECLARE
  removed bigint;
  color text;
  previous text;
  replacement text;
  legacy boolean := false;
BEGIN
  IF TG_TABLE_NAME='match_history_extra_seats' THEN
    IF NEW.owner_id IS NOT NULL THEN RAISE EXCEPTION 'Invalid seat redaction'; END IF;
  ELSIF TG_TABLE_NAME='match_history' THEN
    removed := NEW.meta # OLD.meta;
    IF (NEW.meta IS NULL) <> (OLD.meta IS NULL)
      OR removed & ~16106127360::bigint <> 0 OR removed & OLD.meta <> 0
      OR (NEW.white_id IS DISTINCT FROM OLD.white_id AND (NEW.white_id IS NOT NULL OR NEW.meta & 1073741824 = 0))
      OR (NEW.black_id IS DISTINCT FROM OLD.black_id AND (NEW.black_id IS NOT NULL OR NEW.meta & 2147483648 = 0))
      OR (removed & 1073741824 <> 0 AND NEW.white_id IS NOT NULL)
      OR (removed & 2147483648 <> 0 AND NEW.black_id IS NOT NULL)
      OR (removed & 4294967296 <> 0 AND NOT EXISTS (SELECT 1 FROM public.match_history_extra_seats WHERE match_id=OLD.id AND seat=2 AND owner_id IS NOT NULL))
      OR (removed & 8589934592 <> 0 AND NOT EXISTS (SELECT 1 FROM public.match_history_extra_seats WHERE match_id=OLD.id AND seat=3 AND owner_id IS NOT NULL))
    THEN RAISE EXCEPTION 'Invalid match redaction'; END IF;
  ELSIF TG_TABLE_NAME='game_finished_sessions' THEN
    FOREACH color IN ARRAY ARRAY['white','black','red','blue'] LOOP
      previous := to_jsonb(OLD)->>(color || '_id');
      replacement := to_jsonb(NEW)->>(color || '_id');
      IF previous IS NOT DISTINCT FROM replacement THEN CONTINUE; END IF;
      IF previous IS NULL OR replacement IS DISTINCT FROM ('deleted:' || OLD.id || ':' || color)
        THEN RAISE EXCEPTION 'Invalid participant redaction'; END IF;
      IF NEW.record = replace(OLD.record,to_json(previous)::text,'"deleted"') THEN legacy := true; END IF;
    END LOOP;
    IF NOT legacy AND NEW.record IS DISTINCT FROM OLD.record
      AND NOT delivery_api.redacted(OLD.record::jsonb, NEW.record::jsonb, '')
      THEN RAISE EXCEPTION 'Invalid replay redaction'; END IF;
  ELSE RAISE EXCEPTION 'Unexpected history table'; END IF;
  RETURN NEW;
END $privacy$`;

export const grantTable = sql`
CREATE OR REPLACE FUNCTION delivery_api.grant_table(target text) RETURNS void
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $grant$
DECLARE fields text; r name; d name;
BEGIN
  SELECT runtime,delivery INTO STRICT r,d FROM delivery_api.principals;
  IF target NOT IN ('match_history','match_history_extra_seats','match_history_spaces','game_finished_sessions',
                    'sync_engine_external_events') THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO %I',target,r);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO %I',target,d);
    RETURN;
  END IF;
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, %I, %I',target,r,d);
  EXECUTE format('GRANT SELECT ON public.%I TO %I',target,d);
  EXECUTE format('GRANT SELECT, INSERT ON public.%I TO %I',target,r);
  IF target='sync_engine_external_events' THEN
    -- Provision older schemas using only processing columns already present.
    SELECT string_agg(quote_ident(attname), ', ') INTO fields FROM pg_attribute
      WHERE attrelid='public.sync_engine_external_events'::regclass AND attnum>0 AND NOT attisdropped
        AND attname IN ('status','attempts','next_attempt_at','lease_until','processed_at','last_error','updated_at');
    IF fields IS NOT NULL THEN
      EXECUTE format('GRANT UPDATE (%s) ON public.%I TO %I',fields,target,r);
    END IF;
    RETURN;
  END IF;
  IF target='match_history_spaces' THEN RETURN; END IF;
  fields := CASE target
    WHEN 'match_history' THEN 'white_id, black_id, meta, updated_at'
    WHEN 'match_history_extra_seats' THEN 'owner_id, updated_at'
    WHEN 'game_finished_sessions' THEN 'white_id, black_id, red_id, blue_id, record, updated_at'
  END;
  EXECUTE format('GRANT UPDATE (%s) ON public.%I TO %I',fields,target,r);
  EXECUTE format('CREATE OR REPLACE TRIGGER delivery_redact BEFORE UPDATE ON public.%I
    FOR EACH ROW EXECUTE FUNCTION delivery_api.redact_history()',target);
END $grant$`;
