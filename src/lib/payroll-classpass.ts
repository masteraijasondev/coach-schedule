// Only an explicit ClassPass label identifies an external-pay record.
type Named = { name: string } | { name: string }[] | null;
const marked = (value: Named) => {
  const names = Array.isArray(value) ? value : value ? [value] : [];
  return names.length > 0 && names.every(({ name }) => /\bclass\s*pass\b/i.test(name));
};
export function isClassPassRecord(lesson: {
  lesson_types: Named;
  lesson_students: { students: Named }[] | null;
}) {
  const links = lesson.lesson_students;
  return marked(lesson.lesson_types) ||
    (!!links?.length && links.every(link => marked(link.students)));
}
