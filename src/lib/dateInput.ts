// Typing rules for the DD/MM/YYYY date fields (ArabicDatePicker).

const toLatinDigits = (text: string) =>
  text
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06f0));

/**
 * Cleans what the user typed. Slashes the user typed are kept as they are, so replacing only the
 * day, month or year never moves digits into another part. Slashes are added automatically only
 * while typing forward at the end of the field.
 */
export function formatTypedDate(raw: string, previous: string, caretAtEnd: boolean): string {
  const iso = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;

  const text = toLatinDigits(raw).replace(/[.\-\\]/g, '/').replace(/[^\d/]/g, '').replace(/\/{2,}/g, '/').slice(0, 10);
  const deletingBackwards = previous.startsWith(text);
  if (!caretAtEnd || deletingBackwards) return text;

  if (!text.includes('/')) {
    // Digits only (typed or pasted): 29122026 -> 29/12/2026
    if (text.length < 2) return text;
    if (text.length < 4) return `${text.slice(0, 2)}/${text.slice(2)}`;
    return `${text.slice(0, 2)}/${text.slice(2, 4)}/${text.slice(4, 8)}`;
  }

  const [day, month, ...rest] = text.split('/');
  if (rest.length > 0) return `${day}/${month}/${rest.join('').slice(0, 4)}`;
  if (month.length > 2) return `${day}/${month.slice(0, 2)}/${month.slice(2, 6)}`;
  if (month.length === 2) return `${day}/${month}/`;
  return text;
}

/**
 * DD/MM/YYYY -> YYYY-MM-DD, or null when it is not a real date. A two-digit year is accepted only
 * when the user has finished typing (20 is also the beginning of 2026).
 */
export function parseTypedDate(
  text: string,
  { finished = false, birthDate = false }: { finished?: boolean; birthDate?: boolean } = {},
): string | null {
  const match = text.trim().match(finished ? /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/ : /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  let year = Number(match[3]);
  if (match[3].length === 2) {
    year += 2000;
    if (birthDate && year > new Date().getFullYear()) year -= 100;
  }
  if (year < 1900 || year > 2100) return null;
  const date = new Date(year, month - 1, day);
  if (date.getDate() !== day || date.getMonth() !== month - 1) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
