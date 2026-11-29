-- 1.0.1: bug fixes. Home showed a practice on the day it was opened, not the
-- day it is planned (client only). A song listed a show's own copy of a set as
-- a second setlist (song_usage predates show copies): setlist rows now skip
-- copies; the show row still carries the song's position in its copy.

CREATE OR REPLACE FUNCTION public.song_usage(p_song_id UUID)
RETURNS TABLE (
  kind      TEXT,
  id        UUID,
  name      TEXT,
  "position" INT,
  starts_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_song public.songs := public._require_song(p_song_id);
BEGIN
  RETURN QUERY
  WITH sets AS (
    SELECT sl.id, sl.name, sl.show_id, sl.last_modified,
           (SELECT n FROM (
              SELECT it->>'songId' AS sid,
                     row_number() OVER (ORDER BY (it->>'position')::int NULLS LAST) AS n
                FROM jsonb_array_elements(sl.items) it
               WHERE it->>'type' = 'song') q
             WHERE q.sid = p_song_id::text LIMIT 1)::int AS pos
      FROM public.setlists sl
     WHERE sl.items @> jsonb_build_array(jsonb_build_object('songId', p_song_id::text))
       AND (
         (v_song.context_type = 'band' AND sl.band_id = v_song.context_id::uuid)
         OR (v_song.context_type = 'personal' AND sl.context_type = 'personal'
             AND sl.context_id = v_song.context_id)
       )
  )
  SELECT 'setlist'::text, s.id, s.name, s.pos, NULL::timestamptz
    FROM sets s
   WHERE s.show_id IS NULL
  UNION ALL
  SELECT 'show'::text, sh.id, sh.name, s.pos, sh.scheduled_date
    FROM public.shows sh
    JOIN sets s ON s.id = sh.setlist_id
  UNION ALL
  SELECT 'practice'::text, ps.id, 'Practice'::text, NULL::int, ps.scheduled_date
    FROM public.practice_sessions ps
   WHERE v_song.context_type = 'band'
     AND ps.band_id = v_song.context_id::uuid
     AND ps.scheduled_date >= date_trunc('day', NOW())
     AND (ps.songs @> jsonb_build_array(jsonb_build_object('songId', p_song_id::text))
          OR ps.setlist_id IN (SELECT s.id FROM sets s));
END;
$$;

INSERT INTO public.release_notes (version, title, body) VALUES (
  '1.0.1',
  'Fixes: practice dates, setlists on a song',
  $md$- **Practices stay on their day.** Opening a practice early no longer moves
  it to that day on Home.
- **No more double setlists on a song.** A song in a show's set is listed once,
  under the show.$md$
) ON CONFLICT (version) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body;
