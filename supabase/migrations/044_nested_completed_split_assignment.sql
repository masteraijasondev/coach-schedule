-- Nested completed splits copy from a parent that may itself be a split.
update public.lessons as split
set
  assigned_starts_at = parent.assigned_starts_at,
  assigned_ends_at = parent.assigned_ends_at
from public.lessons as parent
where split.split_from_lesson_id = parent.id
  and split.status = 'completed'
  and parent.assigned_starts_at is not null
  and parent.assigned_ends_at is not null;
