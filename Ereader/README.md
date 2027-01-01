# Marginalia

A paged ebook reader for Project Gutenberg texts, with an optional read-aloud voice that highlights the sentence being spoken.

## Run it

It is plain static files. From this folder:

```
python3 -m http.server 8000
```

Then open http://localhost:8000. To host it, push the folder to GitHub and enable Pages (Settings, Pages, deploy from the main branch). The page must be served over http(s). Opening `index.html` straight from disk will not load the books or the voice worker.

## What is here

- `index.html` is the whole reader: library, paged layout, settings, voice player.
- `relay-worker.js` is the optional Cloudflare relay for reading web links (see "Reading web links").
- `schema.sql` sets up the optional database for syncing across a student's devices (see "Syncing across devices"). Run it once, against your own D1 database; it is not something readers' browsers ever touch.
- `books/catalog.json` lists the curated library (five books); their text is fetched live from Project Gutenberg when clicked, not stored here.
- `make_artifact.py` is only for publishing inside Claude. Ignore it on GitHub.

## Layout

Open the Aa panel to choose how pages are laid out:

- **Pages shown:** a single page, or a two-page spread like an open book, with page numbers and a spine shadow.
- **Columns per page:** 1, 2 or 3 text columns on each page.
- **Text size, typeface, line width and line spacing** apply to every layout. Typeface has a **Dyslexic** option (OpenDyslexic), a typeface designed specifically for readers with dyslexia. The font file (`opendyslexic.woff2`) is bundled alongside `index.html` so it loads reliably with no extra network dependency.

If the window is too narrow for the chosen combination, the reader steps down (fewer columns first, then a single page) and says so in the panel. A two-page spread is on by default on wide screens.

## Reading aloud

Press Listen to open the player. Press play to read from the first sentence on the current page. The page turns by itself and the spoken sentence is highlighted (the highlight can be switched off in settings).

Going back and repeating:

- **Click or tap any sentence** and reading restarts from it, even if it is the one being read. Sentences get a pointer cursor and a hover tint while the player is open.
- **Left and right arrow keys** step to the previous or next sentence. Pressing several times quickly skips straight to the target without speaking the sentences in between. The step crosses chapter boundaries.
- **Up arrow or R** replays the current sentence. The replay button in the player does the same.
- **Space** plays or pauses. While paused, the arrow keys still move the highlight and play continues from there.
- **Page Up and Page Down** (and the buttons under the page) turn pages. Turning a page by hand pauses the page-following until you press "Back to voice".

While the player is closed, the arrow keys turn pages as usual, and `[` and `]` change chapter in both cases.

The word being spoken is lit inside the lit sentence (two separate switches in the Aa panel). With the browser voice the word follows the engine's own word events where it provides them. The read-to-me voices do not report word times, so they are estimated by sharing each sentence's real audio length out by word length and punctuation. It stays close on ordinary prose and can drift a little on long or unusual words.

Two ways to read aloud are available (Aa panel, Voice):

- **Read to me** sends each sentence to your relay. Choose the voice source: **Google** (most natural, reads any language, needs a Google key on the relay) or **Cloudflare** (English). Then choose one of four narrators: younger woman, older woman, younger man, older man. Cloudflare also has a fifth choice, **Standard**: a plainer voice that also reads Spanish. Spanish books use it automatically even when a narrator is chosen. Google uses Leda, Gacrux, Puck and Algenib; Cloudflare uses Aura Luna, Hera, Orion and Zeus. To change a narrator, edit the `PERSONAS` list near the top of the voice code in `index.html`. (Standard used to run on MeloTTS and be far cheaper than the other Cloudflare voices; Cloudflare retired MeloTTS on 2026-11-20, so Standard now runs on Aura-2 and costs about the same as the four narrators, and no longer reads French. Books in other languages, French included, fall back to the browser voice, with a note saying why, unless Google is chosen.)
- **Browser** uses the voices built into your browser or operating system.
- If the read-to-me voice fails, the reader falls back to the browser voice and shows why in the player bar.


## Explaining selections (optional)

Select a word or passage and press "Ask Claude" to get a short explanation in a speech bubble pointing at the selection. It uses your own Anthropic API key, so lookups are paid from your own Claude Console credits.

- **Set up:** create a key in the Claude Console, then paste it into Aa, Lookup (or straight into the bubble the first time). Set a spending limit in the Console. The key stays in this browser's local storage and is sent only to api.anthropic.com. Anyone with access to this browser profile can read it, so use it on your own devices and do not commit it anywhere.
- **Model:** `claude-haiku-5-5` by default (cheap and fast). Change the name in the Model field, for example to `claude-sonnet-5-5` for fuller answers.
- **Language:** Aa, Lookup, Claude language. "Same as the book" (default) answers in the language of the text, so a Swedish book gets Swedish answers. You can also force Svenska or English, or choose Other and type any language. The buttons and messages in the reader stay in English.
- **What is sent:** the selected text, the sentences around it, the book title and author, and the chapter title. The prompt tells Claude not to give away plot beyond that text.
- **Save as note** turns an answer into a note, right from the answer bubble — nothing is saved on its own. The passage then gets a dotted underline (or a solid note underline once you also tag a character), tapping it reopens the saved answer, and it's listed under Contents and in the Auto-notebook's Notes tab. Running the same lookup again reopens the saved note instead of asking Claude again. Notes live in this browser with the book.
- Answers are cached in this browser, so asking about the same selection again costs nothing.
- Text selection does not turn pages or restart reading, even while the voice player is open.

## Lookup modes and notes

Select text and a small bar offers **Define**, **Explain**, **Simplify** (rewrites the selected passage in easier words and shorter sentences, same meaning and order, for students reading above their level), **Analyse** (a short literary analysis) and **Ask** (free-form question), plus **Make a note**. The answer bubble also has mode chips, so you can switch without reselecting. Claude is told the book title and author (never the Gutenberg number).

Claude generates the answer; whether to keep it is up to you. Any answer from Define/Explain/Simplify/Analyse/Ask offers a **Save as note** button alongside Copy — click it to turn that passage into a note carrying the answer, right from the same bubble. Click the underlined words to reopen a saved answer; running the same lookup again just reopens it instead of asking Claude again.

**Notes:** press **B** or the bookmark button in the header to make a note of the current page; select text and choose **Make a note** for a passage, or save a lookup's answer as a note. Every note — page or passage — shows as a small colored tab in the margin next to it, so you can see at a glance where the notes on a page are and open any of them with one click; the Contents drawer also lists all notes with jump and delete. Everything is stored in the browser.

Answers are written for teenage students: simple words, short sentences, and any technical term explained on the spot. The wording lives in `BASE` and `MODES` in `index.html` if you want to tune it.

## Finding text in a book

The magnifying-glass button in the header searches the whole book, not just the page on screen — useful for relocating a passage before a quiz or a discussion. Matches show as a snippet with the hit highlighted and the chapter it's in; clicking one jumps straight to that page. It runs entirely in the browser, with no AI call involved, so it works offline and for any book, including ones without AI access configured.

## Comprehension checks

The "?" button in the header (needs AI access — your own key, or the class relay) writes one short multiple-choice question about the page currently on screen, with three options and a one-line explanation of the right answer once you pick one.

Every one made is saved to the book — right alongside the page it was about — so it can be reviewed later: the auto-notebook's **Checks** tab lists each one with its question, which chapter it's from, its result (Correct, Incorrect, or Unanswered if the dialog was closed before picking), and the right answer. Clicking one jumps back to that page (and closes the notebook); the × removes it. This history travels with the rest of a book's state when syncing across devices is on.

Pressing the button again on the same page always writes a brand new question — earlier attempts for that page are kept, not replaced, so a student (or a teacher looking over their shoulder) can see every attempt, not just the latest.

The Aa panel has a **Comprehension checks** section with an Easy / Medium / Hard difficulty tab. Easy questions stick close to one plainly stated fact on the page; Hard ones ask the reader to connect two details or notice something implied rather than spelled out. It only changes the next question generated — each saved attempt in the Checks tab shows the difficulty it was made at, so a changed setting never relabels old history. This is a per-device reading preference, like text size, so it does not sync across devices.

If the AI gets something wrong — a character's name, a fact from the page, or the interpretation itself — a **Report a mistake** link in the quiz dialog flags that question (click again to undo). A flagged question stays saved and answerable like any other, but its row in the Checks tab gets a visible **Flagged** tag, so a student or teacher can spot and review AI mistakes later. This travels with the rest of the comprehension-check history when syncing across devices is on.

## Auto-notebook

A saved passage is one thing with several optional add-ons, not several separate things: select any passage and choose **Make a note** (same as a quick bookmark) and the note's popup immediately offers **+ character** chips, a free **note** field, and **+ tag** chips, all at once — add any, all or none of them right there, or come back and add more later. Linking a passage to a character works the same way whether it's the first one or already has three: type the name and press Enter; typing a name already in use reuses that character instead of creating a duplicate, so the same person's quotes build up in one place as the book goes on, and one passage can belong to as many characters as it actually involves. It needs no AI key and no internet — it's just selecting and sorting, done entirely by the student.

The underline under a saved passage marks it in the text (dotted and tinted in a character's own colour where it's linked to one, solid otherwise); clicking it reopens the same popup to review or add to what's there. Each character gets its own colour automatically (a small dot next to their name in the Characters list and profile shows which), so a passage's highlight on the page tells you at a glance whose it is — handy once several characters' passages start appearing close together. A passage linked to more than one character is tinted with the first one added; the colour itself is assigned once, in the order characters were created, and stays the same afterwards even across a reload or another device. The **notebook icon** in the header opens the **Auto-notebook** itself, laid out as a vertical strip of tabs down the right side, all reading from that one shared list of saved passages:

- **Overview** — the notebook's own landing page, open by default. A quick summary rather than another list to read: reading progress (percent through the book and which chapter), a few basic counts (characters, notes vs. Assisted Notes, wordlist entries, log entries, tags), a small bar chart of the most active characters by how many passages are linked to them, and a tag cloud. Clicking a character's bar jumps to their card in Characters (selecting and flashing it); clicking a tag jumps to whichever of Notes or Assisted Notes actually has it, already filtered.
- **Characters** — a single column of character rows down the left (about a quarter of the panel's width), ordered by most saved passages first, alphabetically for ties; each row shows just the name and passage count. Clicking a row selects it (replacing whichever was selected) and opens its full profile in the rest of the panel, to the right. An unselected row with any Looks/Persona/Relations filled in also shows a compact one-line summary of them, so there's something to scan without opening it. In the detail pane, a small **✎** next to the name turns it into an editable field — type the new name and press Enter (or click away) to save, or Escape to cancel; a name already used by another character is rejected rather than merging the two. A **×** next to the name deletes the character (after confirming) — its saved passages aren't deleted, just unlinked from them, so they stay listed under Notes; selection then moves to another character, if any are left. An empty character (all its passages unlinked) stays listed too, in case more are coming. The detail pane has:
  - **Looks** and **Persona** — two freeform text boxes for what a character looks like and what they're like, saved as the student types (and whenever they click away, so nothing typed is ever lost).
  - **Relations** — links to other characters, each with its own freeform label (e.g. "sister", "rival", "the fisherman who watches her light"). A dropdown lists characters not already related; **+ Add relation** adds one, which the student then labels. Relations are one-directional (add the reverse from the other character's card if it should show both ways), and the picker only appears once a second character exists. Deleting a character also removes any relation that pointed to them.
  - The linked **passages** — every one, with its note if any, and which chapter it's from, each with a **Go to** jump-back and a **×** to unlink just that passage from this character (the passage itself stays saved under Notes, and under any other character it's also linked to).
  - **Assess my notes**, below the passages, asks Claude for two things at once, built only from this character's own linked passages (plus whatever's filled in under Looks/Persona) — never the rest of the book: a short draft character summary, and an honest, specific critique of the notes themselves (too few passages to say much yet, mostly restating plot rather than interpreting it, a Looks/Persona claim the passages don't actually support, and so on). Both show as a clearly-marked AI draft, with a **×** to dismiss it; dismissing doesn't touch the student's own fields or passages, and reassessing (once more passages are tagged, say) just replaces it. The draft summary has its own **✎** to edit it in place — the student's edit is what's kept and synced from then on, not the original AI wording. Needs the same AI access as Explain/Define elsewhere in the book, and isn't offered until at least one passage is linked.

  Jumping to a character from a highlighted passage, the Map, or Overview's activity chart always selects them first. The Characters tab has its own small sub-tab row above the list, for two other character-focused views:
  - **Timeline** — one horizontal lane per character, stretching from 0% to 100% of the book. Every passage linked to them shows up as a dot positioned where it actually falls (by word count, the same measure the progress bar uses), so a student can see at a glance when a character is introduced, how their appearances are spread across the book, and how two characters' dots line up against each other. Hovering a dot shows its quote; clicking it closes the notebook and jumps straight to that page. A character only appears on the timeline once they have at least one linked passage.
  - **Map** — a node per character (colored the same as their Timeline lane), with a line drawn between any two who are connected. Two characters tagged together on the very same passage get a solid, heavier line — the strongest signal, since it's a deliberate "these two belong together" from the student — while two who only happen to have separate passages in the same chapter get a thinner, dashed one; hovering an edge spells out which it is (and which chapters it's based on). Characters who never connect at all aren't forced onto one crowded ring: the map groups them into separate clusters laid out apart from each other, with a small physics-like simulation spacing out the characters inside each cluster (pulling directly co-tagged pairs closer together) so lines cross as little as possible. Spacing always leaves enough room for every circle and name label, however many characters are on the map or however long their names are, so nothing overlaps even on a small phone screen. It's entirely automatic, built from passages already linked, with no extra tagging. Clicking a node switches to the character list and highlights that character's card. Needs at least two characters with linked passages to draw anything.

  Reading log entries (below) also show up on the Timeline, in their own "Reading log" row as small square markers alongside the character lanes.
- **Notes** — every saved passage the student wrote or tagged by hand, whichever characters (if any) it's linked to, plus every whole-page note (made with the **B** key). Each one can be given one or more hashtags via a combobox — type a new word in **+ tag** and press Enter (a leading # is optional; it's lowercased automatically), or pick one already used elsewhere in the book from its dropdown, so the same tag gets reused instead of drifting into near-duplicates. Remove a tag with the **×** on its chip. Once any note has tags, a word cloud of them appears above the list — more-used tags shown larger — doubling as the filter: clicking one shows only notes with that tag, click it again (or **All**) to clear the filter. This is the same tag editor, and the same list, that the note's own popup offers right after saving — nothing here is a separate copy.
- **Assisted Notes** — its own tab, right next to Notes, for notes that carry a saved AI answer (from **Save as note** on an Explain/Define/Simplify/Analyse/Ask), so it's clear at a glance which is which. It works exactly like Notes — its own tag cloud/filter and tag editor per note — just over a different, AI-assisted set of saved passages. New tags typed in either tab are still drawn from, and suggested from, the same shared vocabulary across the whole book.
- **Suggest tags**, right under the tag editor in that same popup, speeds up tagging. Clicking it instantly offers any tag already used elsewhere in the book that plainly fits this passage (its words appear in the passage or the student's own note, or it's used on another passage linked to the same character) — no AI needed for that part. If AI access is set up, a short Claude-generated batch of extra suggestions follows a moment later, leaning on the book's existing tags so the vocabulary stays consistent rather than sprawling. Every suggestion is a plain chip — click one to add it, same as typing it in; accepted suggestions and tags already on the note drop off the list.
- **Wordlist** — every word added from the reading view (see Wordlist below), alphabetical, each with its definition, a **Go to** back to the page it came from, and a **×** to remove it. **Copy list** copies the whole list as plain text; **Practice** opens the word-practice game. Empty until at least one word has been added.
- **Logs** — a reading log: freeform entries a student writes to reflect on a session, not tied to any selected passage. **+ New entry** opens a short text box; it's stamped with how far into the book the student currently is (the same percentage the footer's progress bar shows) and the chapter they're in. Entries are listed newest first, each with a **Go to** that reopens it for editing (unlike comprehension-check history, a log entry can be changed after saving) and a **×** to delete it.
- **Checks** — every comprehension check made for the book (see Comprehension checks above), most recent first, each with its result, a **Go to** back to the page it was about, and a **×** to delete it. Empty until at least one check has been made.

Saved passages and their characters, tags and notes, the reading log, the wordlist, and comprehension-check history all travel with the rest of a book's state when syncing across devices is on. A book saved under the older, separate bookmark/character shape from before this was unified upgrades automatically and silently the next time it's opened — nothing to do, nothing lost.


## Wordlist

Select a single word and choose **Add to wordlist**. Claude gives a 1 to 10 word definition (same API key and language setting), the word gets a small number in the text, and a footnote appears at the bottom of that page. The auto-notebook's **Wordlist** tab compiles every saved word with its definition in alphabetical order, with a **Copy list** button and a **Practice** button for the word-practice game. Hover a numbered word to see its definition (useful when a page has more footnotes than fit); click it to remove it. Once a book has a wordlist, a strip at the bottom of each page is reserved for footnotes (up to three per page, the rest are listed in the notebook).

## Pictures

Select a word or short phrase and choose **Images**. A lightbox with four tabs shows pictures: **Wikipedia** (article pictures), **Dictionary** (Wiktionary entries), **Photos** (free-to-reuse photos and drawings from Openverse, with author and licence) and **Symbols** (ARASAAC picture symbols for learners, good for verbs and feelings; non-commercial licence). The last tab you used is remembered. The Wikipedia tab shows pictures from matching articles (click one to enlarge, with a link to the article). You can edit the search term in the box. **Search Google Images** at the bottom opens a new tab with SafeSearch on; tick "Add the book title" to narrow a character name to the book. No Claude call is made, so it costs nothing. Words that are hard to picture (abstract words) usually give no results, so use Define or Explain for those. The Wikipedia language follows the Claude language setting (Svenska uses sv.wikipedia.org).

## Reading web links

Paste a web address into the search box and press Open. Marginalia fetches the page through a small relay that you run yourself, picks out the article text (menus and ads are removed, the same way a browser's reader mode does it), splits it into chapters at the headings and opens it. Define, Explain, Simplify, Images, notes, the wordlist and reading aloud all work on it. The page is saved in your browser, with an "Open the original page" link in Contents.

Browsers cannot read other websites directly, which is why the relay is needed. `relay-worker.js` is a ready-made relay for Cloudflare Workers (free plan, about 100,000 requests a day).

Set it up once:

1. Make a free account at cloudflare.com, then open **Workers & Pages** and choose **Create** and a new Worker (the "Hello World" starter is fine). Give it a name such as `marginalia-relay`.
2. Open the Worker's code editor, replace everything with the contents of `relay-worker.js`, and on the line `const ALLOWED_ORIGINS` put the address of your Marginalia site, for example `"https://yourname.github.io"` (no path, no slash at the end). Only that site can use your relay. Click **Deploy**.
3. Copy the Worker's address (it ends in `.workers.dev`). In Marginalia, open **Web links: relay address** under the search box, paste it and press **Save and test**.

The relay only fetches public web pages (it refuses private network addresses), allows pages up to 4 MB, and does not support PDFs, files, pages that need a login, or pages that only build their text with JavaScript. Everything students paste passes through your Worker, so nothing goes to a third party. If you test from your own computer, add `"http://localhost:8000"` (or whichever address you use) to ALLOWED_ORIGINS too. The version published inside Claude has a different address, so link reading is meant for your GitHub site.

## Line focus (reading ruler)

For readers who lose their place, the Line focus button in the header highlights one line at a time.

1. **Hover mode:** move the pointer and the line under it is highlighted, that line only.
2. **Click to lock:** clicking a line locks the highlight there. The pointer no longer moves it. Use the arrow keys (up and down, or left and right) or the on-screen arrows in the bar below the page to step to the previous or next line. At the end of a page the highlight continues on the next page, and across chapters.
3. **Esc** releases the lock and returns to hover mode. Pressing the Line focus button again switches the mode off.

Clicking a line locks it instead of turning the page, so turn pages with the arrow buttons, Page Up and Page Down, a swipe, or the arrow keys in hover mode. Aa, Line focus has a choice of highlight colour (yellow, green, blue, pink) and an option to dim the rest of the page. The mode and colour are remembered. While a line is locked the arrow keys belong to it, so release it with Esc to step through sentences by voice with the arrow keys. It works in single-page, spread and multi-column layouts.

In the Aa panel, **Extend highlight** (Off, 1, 2 or 3) also lights that many lines above and below the active line, in the same column. Each step away is fainter than the last.

## Adding books

The built-in library is a short, curated list in `books/catalog.json` (`id`, `title`, `author`, `words`), currently five books. Clicking one fetches its text live from Project Gutenberg (`gutenberg.org/ebooks/<id>.txt.utf-8`) through the relay — the same relay the class code already unlocks, since gutenberg.org does not add the CORS headers a browser needs to read it directly. This needs no setup beyond the relay already being configured; nothing is pre-downloaded or stored in this repo any more.

To change which books are offered, edit `books/catalog.json`: each entry needs `id` (the Gutenberg ebook number), `title`, `author`, and `words` (an approximate word count, just for the "X h to read" estimate shown before opening — look the number up or estimate it, it does not need to be exact). The page also accepts a dropped `.txt`, `.html`, `.epub` or `.pdf` file for anything not in the library.

## Notes

- Reading position, settings and added books are stored in your browser only.

## Google voices (Gemini text-to-speech) in the Fast voice

Google's Gemini voices are much more natural than the Cloudflare ones, and they read any language, Swedish included (the voice detects the language by itself).

1. Get a key: Google AI Studio → Get API key (a free key is enough).
2. Cloudflare: your Worker → Settings → Variables and Secrets → Add → type **Secret**, name `GEMINI_API_KEY`, value = the key. Replace the Worker code with `relay-worker.js` and Deploy.
3. Reload Marginalia. Aa → Voice → Voice engine **Fast**. The voice list now starts with 30 "Google: …" voices.

Notes
- Same protection as the Claude key: only sites in `ALLOWED_ORIGINS` may use it, and if `CLASS_CODE` is set, students type the class code in the Aa panel (under Lookup).
- Each sentence is one request to Google. Check your free-tier limits for the model in AI Studio. If Google says the allowance is used up, the reader says so and carries on with the browser voice; choose Fast again to retry.
- **Privacy:** on Google's free tier, Google may use the text sent to it to improve its products. Books from Gutenberg are public, but text from a file or web page a student adds is sent too. Google's paid tier does not use it that way.
- Cost if you ever move to the paid tier: about $0.81 per hour of speech for `gemini-3.8-flash-tts` and about $0.54 for `gemini-3.8-flash-lite-tts` (Google lists both prices as doubling on 1 January 2027).
- Optional Worker variables: `GEMINI_TTS_MODEL` (default `gemini-3.8-flash-tts`; `gemini-3.8-flash-lite-tts` is the cheaper one) and `GEMINI_TTS_STYLE` (a short delivery direction, for example "calm, clear audiobook narration").
- Speed changes the pitch a little, as with the other Fast voices.

## Reading style for Google voices
With a Google voice selected, the Voice card in the Aa panel shows a "Reading style" box. Write how the narrator should sound, or press "Suggest a style for this book" and Claude writes one. It is saved with the book and sent with every sentence (the Worker passes it to Google as a speech style, up to 300 characters). Changing it takes effect on the next sentence. `GEMINI_TTS_STYLE` in the Worker is only the fallback for books with no style of their own.

## Word practice
In the auto-notebook's Wordlist tab, **Practice** opens a short match game on the words you have added: ten questions at a time, mixing "what does this word mean?" and "which word means this?", with four choices. Keys 1 to 4 answer, Enter goes on, Esc closes. A missed word comes back a couple of questions later; the result screen lists the misses and can replay only those. Wrong answers are borrowed from your other wordlists, so you need at least 4 words in total. How each word went is saved with the book, and weaker or new words are picked first next time. No AI calls are used.

## Doomscroll layout
Aa, Reading layout, **Doomscroll** turns the book into one sentence per full-height card that snaps vertically, like a short-video feed. Scroll, swipe, or use the arrow keys, Space and the footer buttons (one sentence per flick, even on a coasting trackpad). The chapter title is the first card of each chapter and stepping past the last card opens the next chapter. The page layout keeps running underneath (hidden), so selecting a word still gives Ask, Define and Make a note, marks and the wordlist still show, and Listen follows the card and highlights the spoken word; scrolling while listening moves the voice to that card. Very long sentences shrink to fit their card. Switching back to Pages lands on the page you were on. Not in this mode: line focus, illustrations and the margin tabs (they belong to the page layout).

## Students type only the class code
Open `index.html`, find `const DEFAULT_RELAY=""` and put your Worker address between the quotes (for example `https://marginalia-relay.yourname.workers.dev`). Readers then never see the relay setting: the app asks that relay by itself, and the class code box appears in the Aa panel, under Lookup. An address a reader saved earlier still wins over the built-in one. The address is visible in the page source, so keep `ALLOWED_ORIGINS` set to your site address and keep the `CLASS_CODE` secret as the real lock.

## PDF uploads
Drop a `.pdf` file the same way as a Plain Text, HTML or EPUB file. It is read entirely in the browser, using the pdf.js library loaded from a CDN only when a PDF is actually opened. Marginalia reconstructs paragraphs from the text's position on each page (a bigger vertical gap, or an indented first line, starts a new paragraph), and keeps the PDF's own title and author if it has them. A PDF that is a scan of pages, with no real text layer, cannot be read this way, and neither can one whose text extracts as garbled characters (this happens with some PDFs made from Word, often through Adobe, when the file does not record how its letters map to its font) or a password-protected one; the app says so rather than opening a broken book. If a PDF won't open, Word's own "Save as PDF" usually avoids the garbled case, or upload the Word file saved as Plain Text or HTML instead.

## Picture behind the text (Doomscroll)
In Doomscroll, the most recently generated illustration for the book sits behind the sentence cards as a very faint full-screen background. Aa, under Reading layout, has a **Picture behind the text** switch (Off/On, on by default) to turn it off if it's distracting. It only shows once a book has at least one illustration, and it updates automatically as new illustrations are generated or removed.

## Syncing across devices

By default, everything (reading position, margin notes, passage notes, the word list, quiz progress, comprehension checks, illustrations) stays in one browser on one device. Aa, under **Syncing across devices**, lets a student carry all of that to another device instead, through your relay.

A student is identified by the **class code** (above, in Lookup) plus the **name they type** — not a password, so it trusts students to type their own name consistently. Nothing else is needed to identify them: no accounts, no email addresses.

**Set it up once, in addition to the relay itself:**

1. In the Cloudflare dashboard, open your Worker, then **Settings → Bindings → Add → D1 database**. Create a new database (any name, e.g. `marginalia`) and bind it to the Worker with the variable name **DB**.
2. Run `schema.sql` against that database once. Easiest from the dashboard: open the database, **Console**, paste the contents of `schema.sql`, run it. (With `wrangler` installed instead: `wrangler d1 execute <your-db-name> --remote --file=schema.sql`.)
3. Re-deploy the Worker with the latest `relay-worker.js` (same as any other update to it).
4. In Marginalia, Aa panel, type a name and switch **Sync across devices** on. Do this on each of the student's devices, with the same name and the same class code.

If step 1–2 are skipped, the switch stays present but the panel says syncing isn't set up — nothing else breaks.

**What actually travels, and what doesn't:** margin notes, passage notes, the word list, quiz stats, reading position, and illustration captions/prompts are kept as one small record per book in your D1 database — never the book's own text. A library book re-fetches its text from Project Gutenberg the first time it's opened on a new device (same as opening it there for the first time normally); a web link re-fetches the same way, from its own address. An **uploaded file** has no such address, so for those the extracted text travels too, as part of that one record — very large uploads can occasionally be too big to sync (the panel says which book, and why; nothing else is affected). Illustrations themselves are not re-uploaded either: they already live in the relay's shared picture cache (the same cache classmates' copies come from — see `PICS` above), addressed by a key any device can work out for itself, so only that key needs to travel. A picture that has aged out of that cache (after 120 days with nobody looking at it) won't come back; its caption does.

**How it behaves:** a device pushes its changes a few seconds after you stop reading or editing, and again when the tab is hidden or closed, so nothing waits around unsaved. It also checks for anything pushed from another device once a minute, and whenever you open a book or the panel notices the name or class code changed. Before pushing any change, a device first pulls and folds in whatever another device has already synced for that book, so a tab that's been left open for a while doesn't overwrite notes, words, characters or other entries it never saw — margin notes, passage notes, the word list, character entries and auto-notebook log lines from two devices are combined rather than one replacing the other. Only a handful of whole-book fields that don't make sense to combine (reading position, the illustration style, chapter text itself) fall back to whichever device's change is more recent.

**Scale:** easily enough for one class on Cloudflare's free tier (D1: 5 GB storage, 100,000 row-writes and 5 million row-reads a day). This keeps a small amount of PII (whatever name a student types) in your Cloudflare account alongside the class code, which is a step up from the fully local, anonymous-by-default behaviour elsewhere in the app — worth a moment's thought for your school's own policies before turning it on.

## Teacher dashboard

`teacher.html` (next to `index.html`, not part of the student-facing reader) shows everything a class has synced: reading progress, notes and auto-notebook characters, the word list, comprehension-check results, and reading-log reflections, grouped by student. It is a separate page with its own password, so it can be deployed and shared with a teacher without opening any of this up to students.

**Set it up once, in addition to syncing across devices (above), which it depends on:**

1. In the Cloudflare dashboard, open your Worker's **Settings → Variables and Secrets**, and add a **secret** named `TEACHER_KEY` (any password you choose). If you already set this for letting a teacher replace a shared picture, the same one is reused here.
2. Re-deploy the Worker with the latest `relay-worker.js`.
3. Open `teacher.html` (it's published alongside `index.html`, so the same site address works — e.g. `https://yourname.github.io/Ereader/teacher.html`). Enter the relay's address and the `TEACHER_KEY` password.

**How it's protected:** the password is checked by the Worker itself, not just hidden on the page — a request without the right `TEACHER_KEY` gets no student data back, a 401 error instead. The key is kept only in the browser tab's own session (not saved long-term), so a shared classroom computer isn't left logged in. It is **one shared password, not separate teacher accounts** — anyone who knows it can see the whole class's data, so keep it to yourself and change it (just edit the secret) if it ever leaks.

**What it shows, and what it leaves out:** a roster table (one row per student per book, with a progress bar and when they were last seen, filterable by name) that opens into a detail view with five tabs — Notes, Characters, Wordlist, Comprehension, Reading log. To keep responses small and avoid shipping chapter text or illustrations through the dashboard, the heavier per-book fields (the book's own chapter text, illustrations, illustration style notes) are stripped out on the Worker before they're sent; chapters show as "Chapter 2 of 5" rather than by title because of this.

Without `TEACHER_KEY` set, or without syncing set up (see above), the login screen explains what's missing rather than failing silently.
