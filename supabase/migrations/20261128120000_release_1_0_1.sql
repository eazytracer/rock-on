-- 1.0.1: bug fix release (Home showed a practice on the day it was opened,
-- not the day it is planned). No schema change; release notes row only.

INSERT INTO public.release_notes (version, title, body) VALUES (
  '1.0.1',
  'Practice dates on Home',
  $md$- **Practices stay on their day.** Opening a practice early no longer moves
  it to that day on Home.$md$
) ON CONFLICT (version) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body;
