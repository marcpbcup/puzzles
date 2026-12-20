// Word helpers shared by the word bank, share codes and word puzzles.
// No DOM use here: this file is also loaded by the Node tests.

/** "Pokémon" -> "POKEMON", "Lake House" -> "LAKE HOUSE": capitals, accents removed, only A–Z and single spaces. */
export function displayForm(word) {
  return String(word ?? '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The letters that go in a grid: "Lake House" -> "LAKEHOUSE". */
export function gridLetters(word) {
  return displayForm(word).replace(/ /g, '');
}

export const MIN_LETTERS = 3;
export const MAX_LETTERS = 20;

/** Returns an error message for a word that can't be used, or '' if it's fine. */
export function checkWord(word) {
  if (/[0-9]/.test(String(word ?? ''))) return 'Words can only use letters, not numbers.';
  const n = gridLetters(word).length;
  if (n === 0) return 'Please type a word using letters.';
  if (n < MIN_LETTERS) return `Words need at least ${MIN_LETTERS} letters.`;
  if (n > MAX_LETTERS) return `That word is too long (at most ${MAX_LETTERS} letters).`;
  return '';
}
