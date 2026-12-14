/**
 * Diagnosa murni untuk secret Notion. HANYA fakta non-sensitif (boolean + panjang); tidak pernah mengembalikan,
 * mencatat, atau menurunkan (prefiks/sufiks/hash) karakter dari nilai aslinya.
 */
export interface NotionKeyFacts { present: boolean; length: number; hasWhitespaceInside: boolean; hasNonAscii: boolean; looksLikeNotionToken: boolean }
export interface NotionDbFacts { present: boolean; normalizedOk: boolean }

const TOKEN_RE = /^(ntn_|secret_)[A-Za-z0-9]{20,}$/;

export function describeNotionKey(key: string | undefined | null): NotionKeyFacts {
  const t = (key ?? "").trim();
  return {
    present: t.length > 0,
    length: t.length,
    hasWhitespaceInside: /\s/.test(t),
    hasNonAscii: /[^\x20-\x7e]/.test(t),   // titik masking (•), karakter kontrol, dll.
    looksLikeNotionToken: TOKEN_RE.test(t),
  };
}

export function describeNotionDatabaseId(id: string | undefined | null): NotionDbFacts {
  const t = (id ?? "").trim();
  return { present: t.length > 0, normalizedOk: /^[0-9a-fA-F]{32}$/.test(t.replace(/-/g, "")) };
}

/** Pesan tepat bila secret jelas tidak valid (tanpa panggilan keluar); null bila tampak wajar. */
export function secretProblem(k: NotionKeyFacts, d: NotionDbFacts): string | null {
  if (k.present && (k.hasNonAscii || k.hasWhitespaceInside || !k.looksLikeNotionToken)) {
    return `NOTION_API_KEY does not look like a Notion token (length ${k.length}). Copy the full token that starts with ntn_ from the integration page and paste it again as a Secret.`;
  }
  if (d.present && !d.normalizedOk) {
    return "NOTION_DATABASE_ID does not look like a Notion database id. Copy the 32-character id from the database URL (letters a–f and digits; dashes optional) and paste it again as a Secret.";
  }
  return null;
}
