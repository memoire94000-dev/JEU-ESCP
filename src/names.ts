/** Nettoyage des pseudos et bornes des scores, communs aux salles et aux classements. */

const BLOCKED = new Set([
  "pute", "putes", "salope", "salopes", "connard", "connards", "connasse", "encule", "enculee", "enculer",
  "merde", "nique", "ntm", "fdp", "batard", "negro", "negre", "nazi", "hitler", "bite", "couille", "couilles",
]);

/** Texte libre nettoyé : caractères invisibles retirés, longueur bornée, vide si un mot interdit apparaît. */
export function cleanText(raw: unknown, max = 16): string {
  if (typeof raw !== "string") return "";
  const text = raw
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff<>&"]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
  const words = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/);
  return words.some((w) => BLOCKED.has(w)) ? "" : text;
}

export const cleanPseudo = (raw: unknown): string => cleanText(raw, 16);

export const GAME_CAPS: Record<string, number> = {
  dates: 5000, escape: 7000, snake: 6000, clic: 12000,
  "imrt-dates": 5000, "imrt-escape": 7000, "imrt-snake": 6000, "imrt-clic": 12000,
  "prepa-dates": 5000, "prepa-pendu": 10000, "prepa-snake": 6000, "prepa-clic": 12000,
};
