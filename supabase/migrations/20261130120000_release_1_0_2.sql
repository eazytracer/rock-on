-- 1.0.2: shows could not be edited or deleted on production.
--
-- delete_show, update_show and the other show functions are SECURITY INVOKER
-- and call the helpers _show_lock / _show_apply, which Phase 4 only revoked
-- from PUBLIC. Local Supabase's default privileges grant new functions to
-- authenticated, so it worked locally; production's grant only service_role,
-- so a signed-in member got "permission denied for function _show_lock".

GRANT EXECUTE ON FUNCTION public._show_lock(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public._show_apply(UUID, JSONB) TO authenticated;

-- Same gap on two January tables (before the grants lint): a song's "My note"
-- and its note entries were refused on production. RLS policies already
-- scope them; only the table privilege was missing.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.song_personal_notes TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.song_note_entries TO authenticated;

-- Match production's default so a missing GRANT fails locally too: functions
-- created from here on are executable only by what their migration grants.
-- (A no-op on production, whose default is already service_role only.)
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO service_role;

INSERT INTO public.release_notes (version, title, body) VALUES (
  '1.0.2',
  'Shows can be edited again',
  $md$- **Editing and deleting shows works again.** Changes to a show were being
  refused with a permissions error.
- **My note on a song saves.** Your personal note on a song was refused the
  same way.$md$
) ON CONFLICT (version) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body;
