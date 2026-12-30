# Puzzles for Mom

A large-print puzzle app that works offline. It has no accounts, no ads and no tracking, and it can be added to an iPad or iPhone home screen. It is plain HTML, CSS and JavaScript, with no build step.

**Status:** Photo jigsaw ✅ · Word search ✅ · Sudoku ✅ · Sliding numbers ✅ · Crossword ✅

## Folder layout

```
public/                  ← THE WEBSITE. Deploy this folder and nothing else.
  index.html             app page (noindex meta tag)
  config.js              ← title, greeting, passcode (edit me)
  data/words.json        ← starter word bank (edit me)
  robots.txt             asks search engines to stay away
  manifest.webmanifest   home-screen app settings
  sw.js                  offline support (service worker)
  css/app.css            all styling (light/dark, large print)
  js/
    app.js               home screen, passcode, codes, settings
    rng.js               seeded random numbers (mulberry32)
    codes.js             share-code encode/decode
    storage.js           saved games and settings (localStorage)
    photos.js            photo library and "my photos" (IndexedDB)
    share.js             Share dialog
    ui.js                screen/dialog helpers
    games/jigsaw-core.js jigsaw generator (pure, tested)
    games/jigsaw.js      jigsaw screens
    games/wordsearch-core.js  word search generator (pure, tested)
    games/wordsearch.js  word search screens
    games/sudoku-core.js generator + solver (pure, tested)
    games/sudoku.js      Sudoku screens
    games/sliding-core.js sliding puzzle shuffle + rules (pure, tested)
    games/sliding.js     sliding puzzle screens
    games/crossword-core.js crossword layout (pure, tested)
    games/crossword.js   crossword screens and letter keyboard
    words-util.js        word clean-up shared by codes and puzzles
    wordbank.js          word bank storage, import/export
    wordbank-screen.js   the in-app Word List screen
  photos/                written by the photo uploader (or `npm run photos`): don't edit the JPEGs by hand
    photos.json          ← titles and captions (edit me)
    thumbs/
  icons/
photos-source/           only for the by-hand photo route (never published)
tools/build-photos.mjs   shrinks photos, strips GPS/EXIF, writes photos.json
tools/make-icons.mjs     home-screen icons
tests/                   generator tests (`npm test`)
```


## One-time setup

You need [Node.js](https://nodejs.org) 18 or newer.

```bash
npm install
```

## Adding family photos

### The easy way: upload on GitHub (anyone in the family)

Original photos live in a separate **private** repository, **marcpbcup/puzzles-photos**. Anyone you invite there can add photos from a browser:

1. Open https://github.com/marcpbcup/puzzles-photos and tap **Add file → Upload files**.
2. Pick photos. **The file name becomes the title** in the app (`Elrod at the beach.jpg` → "Elrod at the beach").
3. Tap **Commit changes**.

A GitHub Action in that repository then shrinks each photo to 1600 px, **removes all metadata including GPS location**, makes thumbnails, and pushes only the cleaned copies to this repository's `public/photos/`. The site republishes itself, so photos appear in about 2–3 minutes. **Photos delete themselves 30 days after upload:** once a day the Action deletes older originals from puzzles-photos and their copies here. Uploading a photo again starts a new 30 days, and deleting one sooner removes it straight away. Old copies stay in this public repository's git history. The originals never reach this public repository.

Setup: the Action publishes with an SSH deploy key. Its public half is under this repository's Settings → Deploy keys ("Photo uploader", write access), and its private half is the `SITE_DEPLOY_KEY` secret in puzzles-photos. It doesn't expire. Invite family members under puzzles-photos → Settings → Collaborators. The three sample photos disappear the first time real photos are uploaded.

After the uploader has run, pull before you change anything here (`git pull`), because it commits to this repository.

To change a title or add a caption (shown when the puzzle is finished), edit `public/photos/photos.json` here. Uploads keep your edits. The photo **id** (from the file name) goes into share codes, so don't rename a photo after codes for it have been shared.

### By hand (on this computer)

Only use this if you're *not* using the uploader, since each route replaces the other's photos. Put photos in `photos-source/` and run `npm run photos`. The script does the same resizing and metadata removal. iPhone HEIC photos must be exported as JPEG first.

"Use my own photo" in the app lets Mom add pictures from her camera roll. Those are shrunk on the device and kept only there. If she shares a code for one, another device shows "This photo is only on this device."

## Adding words

The word search and crossword use a shared word bank. Each word has a **text**, any number of **groups** (tags), and a **clue**, which the crossword uses (words without a clue are left out of crosswords).

- **Groups:** the starter list uses *Charlotte*, *Samuel*, *Both* and *Family*, so a puzzle can be built from one grandchild's words or from all words. Please don't use the kids' names *as words*; use them as groups.
- **Letters only:** "Pokémon" is shown like that in the word list and written POKEMON in puzzles. Spaces are dropped in grids ("Lake House" → LAKEHOUSE). Numbers aren't allowed.
- **Starter list:** `public/data/words.json`, a list of `{"text", "tags", "clue"}`. When you change it and redeploy, every device updates: starter words that changed or were removed are updated, new ones are added, and words someone added or edited in the app are kept. No version number to bump.
- **In the app:** Home → **Word list** lets you add, change and remove words, pick groups for each word (or make a new group), and show just one group's words.
- **Backups and moving words between devices:** Word list → **Save a backup file** writes `puzzle-words.json`. **Load words from a file** adds those words (and any new groups or clues for words already there), or replaces the list. It also reads older backup files and `data/words.json`.

Word search setup lets you choose **All words** or one group, a size (8×8 with 6 words, 10×10 with 8, or 12×12 with 10), and a difficulty: *Easy* is across and down, *Medium* adds corner to corner, and *Hard* adds backwards. Words longer than the grid are skipped.

## Sudoku

Every Sudoku is made fresh from a seed. The app fills a complete grid, then empties squares one by one in a seeded order. A square is only emptied if the puzzle still has **exactly one solution**.

| Level | Numbers given | Rule |
|---|---|---|
| Easy | 40 | always solvable with simple logic (no guessing) |
| Medium | 32 | always solvable with simple logic (no guessing) |
| Hard | 26 | one solution, but may need trickier reasoning |

How it plays: tap a square, then tap a number. Tapping the same number again takes it out.

- **Notes** pencils in small numbers. Placing a number tidies that number out of the notes in its row, column and box.
- **Mistakes in red** is on by default and can be turned off in Options. A number counts as a mistake if it differs from the solution.
- **Hint** fills in the selected square. With nothing selected, it fills a square that simple logic can solve next.
- **Undo** takes back moves, back to the start of the session.
- A number button fades once all nine of that number are placed correctly.
- A keyboard works too: 1–9, Backspace, the arrow keys, and N for notes.

## Sliding numbers

Choose 3 × 3 (numbers 1–8) or 4 × 4 (numbers 1–15). Each puzzle starts from the solved board and makes hundreds of random *legal* slides from the seed, so it can always be solved. Simply shuffling the numbers would make an impossible puzzle half the time. Boards that end up too close to solved get more slides.

- Tap a tile next to the empty space to slide it in. Tapping one further along the same row or column slides the whole line. Each tile that moves counts as one move.
- Tiles that can move have an orange edge. Tiles in their right place turn green (can be turned off in Options).
- **Undo** takes back moves. **How it should look** shows the finished board.
- Arrow keys work on a keyboard.

## Crossword

Built from the word list: choose a group (or all words) and a size (Small 5 words, Medium 8, Large up to 12). **Only words with a clue are used**, so give the words you want in crosswords a clue in the Word list or `words.json`. Words cross each other with the usual rules: no two words side by side, nothing touching end to end, and every letter belongs to a clued word. The grid is at most 12 × 12, so squares stay big enough on a phone.

- Tap a square to pick a word. Its clue shows in the bar above the grid, with the letter count, such as "(2 words: 4, 5)" for "Lake House". Tap the same square again to switch between Across and Down.
- Type with the big on-screen letter keys (no iPad keyboard popping up). Each letter moves to the next square. A finished word moves on to the next clue.
- **Back / Next** step through the clues, and **All clues** lists them. On iPad landscape, the clue list sits beside the grid and finished clues get a ✓.
- **Hint** fills in one letter. Options has **Fill in this whole word**, and wrong letters in red, which is on by default and can be turned off.
- A real keyboard works too: letters, Backspace, arrow keys, and Tab or Enter for the next clue.

## Passcode

Edit `passcode` in `public/config.js` (use `''` for none). Each device asks for it once.
This is a curtain, not a lock: anyone who opens `config.js` can read it, and the photo files themselves are at public URLs. Combined with `noindex` and `robots.txt`, it keeps strangers and search engines out, but it is not real security.

## Share codes

Every puzzle comes from a seed, so the same code always gives the same puzzle on any device. In a puzzle, tap **Share** to get a code, copy a link, or send it with the iPad share sheet. On another device, use **Enter a puzzle code** or just open the link (`…/#code`).
Jigsaw codes are about 18–27 characters long, depending on the photo id. Sudoku and sliding codes are 8 characters. Crossword codes carry every word *and* clue, so they're long (about 150 characters for a small one, 250 for medium, 350 for large). Clues are packed at 6 bits per character, but sending the link is easiest. Word search codes carry the word list itself, so the puzzle is identical even on a device with a different word bank. They're packed at 5 bits per letter: about 60 characters for 8 words, or 80 for 10 longer words. Capital and small letters matter. A mistyped code is caught by a checksum and shows a friendly message.

## Deploying

The site is the `public/` folder. Any static host works, and it works in a sub-folder too.

**Netlify Drop (easiest):** go to <https://app.netlify.com/drop> and drag the `public` folder onto the page. To update later, drag it onto your site's *Deploys* page.

**GitHub Pages:** push this project to a GitHub repo, then go to Settings → Pages → Source and choose **GitHub Actions**. The included workflow (`.github/workflows/pages.yml`) publishes `public/` on every push to `main`. Your originals in `photos-source/` are git-ignored, so they're never uploaded.

**Updates:** devices pick up new versions when they're online. App files are checked each launch, and changed photos get a new URL automatically. No version numbers to bump.

## Putting it on Mom's iPad

1. Open the site in **Safari** and enter the passcode.
2. Tap the Share button, then **Add to Home Screen**.
3. Open it from the home screen and enter the passcode once more. The home-screen app keeps its own storage, separate from Safari.
4. Open each puzzle type once while on Wi-Fi. After that, everything works offline, including all the family photos, which are saved in the background.

Saved games and "my photos" stay on that device. Deleting the home-screen icon deletes them.

## Testing

```bash
npm test
```

This checks that the same seed gives the same puzzle, that codes (including word lists) decode back to what was encoded, that bad codes are rejected, and that jigsaw neighbours share edges. For word search, it generates 1,800 puzzles across every size and difficulty. It checks that every word gets placed, can be read in the grid, and only goes in allowed directions, and that selecting a word forwards or backwards finds it. For Sudoku, it checks 180 puzzles across all levels: each has exactly one solution that matches the stored one, and every Easy and Medium puzzle can be solved by logic alone. For sliding numbers, it checks 1,000 puzzles: each is properly scrambled and passes the standard solvability rule, a few 3 × 3 boards are actually solved by searching every position, and tile slides behave correctly. For crosswords, it builds 180 puzzles from the starter words and checks the crossword rules: every word fits and reads correctly, no stray letter runs, one connected grid, correct numbering, and the code rebuilds the same grid. Clues with punctuation, accents and emoji survive the code.

**Important once Mom is using it:** don't change the puzzle generators (`*-core.js`) or `rng.js` after you've shared codes. A code stores the seed and settings, not the finished puzzle, so a changed generator would turn old codes and saved games into different puzzles.

To try it locally (offline mode needs a real server, not a double-clicked file):

```bash
npm run serve
```

Then open <http://localhost:8080>.
