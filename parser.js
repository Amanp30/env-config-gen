import fs from 'fs';

/**
 * Parse a single .env file into sections
 * Returns: [{ comment, entries: [{ key, value }] }]
 */
export function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return [];

  const raw   = fs.readFileSync(filePath, 'utf-8');
  const lines = raw.split('\n');

  const sections = [];
  let currentSection = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      currentSection = null;
      continue;
    }

    // section header comment  e.g.  # ─── SERVER ───
    if (trimmed.startsWith('#')) {
      currentSection = { comment: trimmed, entries: [] };
      sections.push(currentSection);
      continue;
    }

    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;

    const key = trimmed.slice(0, eqIdx).trim();
    let   val = trimmed.slice(eqIdx + 1).trim();

    // strip surrounding quotes
    if ((val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }

    if (!currentSection) {
      currentSection = { comment: null, entries: [] };
      sections.push(currentSection);
    }

    currentSection.entries.push({ key, value: val });
  }

  return sections;
}

/**
 * Merge base sections with override sections (from env-specific file).
 * Override values win. New keys from override are appended.
 */
export function mergeSections(base, override) {
  // flatten override into a key→value map
  const overrideMap = new Map();
  for (const section of override) {
    for (const { key, value } of section.entries) {
      overrideMap.set(key, value);
    }
  }

  // apply overrides to base
  const merged = base.map(section => ({
    comment: section.comment,
    entries: section.entries.map(({ key, value }) => ({
      key,
      value: overrideMap.has(key) ? overrideMap.get(key) : value,
    })),
  }));

  // find keys in override that don't exist in base → append as new section
  const baseKeys = new Set(base.flatMap(s => s.entries.map(e => e.key)));
  const newEntries = [];

  for (const section of override) {
    for (const { key, value } of section.entries) {
      if (!baseKeys.has(key)) newEntries.push({ key, value });
    }
  }

  if (newEntries.length > 0) {
    merged.push({ comment: `# ─── (from env override) ───`, entries: newEntries });
  }

  return merged;
}
