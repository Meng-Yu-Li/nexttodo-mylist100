# MyList100 Wishlist

[简体中文](README.md)

Write down the things you really want to make happen — what to buy, where to go, what to learn, what to do — with no limit on how many you keep. Each wish can have a category, a desire level (1–5 stars), a progress value (0–100%) and a note. Tick a wish off when it comes true, or let it go. Everything is kept in your NextTodo account and synced across your devices. Cards follow your NextTodo theme, so they blend in with native cards — including themes with background art or frosted glass.

## How to use

- Once installed, a MyList100 page is added: in the left column on a computer, and under More in the bottom bar and in the sidebar on a phone. The top card gives an overview: how many wishes are achieved out of the total, a progress bar, how many are still wished for and how many are achieved, plus the average progress of active wishes; add wishes with the “＋ New wish” button below the list (or “Write your first wish” when empty).
- Tap “New wish” to add your first wish: the name is required (up to 80 characters); pick a category — defaults are To buy, To visit and To learn, and you can add or remove your own in Settings (up to 12 categories, 12 characters each); set desire from 1 to 5 stars (1 star: maybe someday, 5 stars: must make it happen), lit stars are always red regardless of the theme accent; set progress with the draggable progress bar (0–100%, 5% steps); tick “Numeric” beside it to fill in a target, current value and change (which may be negative and is added to the current value) — progress is calculated as current ÷ target; add a note of up to 500 characters.
- The round check on the left of each card marks a wish as achieved (recording today's date, setting progress to 100% and playing the done sound); tap again to restore it to wishing. An achieved wish can also be let go or deleted from its edit page.
- Cards show the category, stars, progress bar and a note preview; regular wishes show the percentage, numeric wishes show “current / target · percentage”.
- Tap the body of a card to edit: change the title, category, stars, progress and note, mark it as achieved, restore it, let it go or delete it. Letting go and deleting ask for confirmation; deleting can't be undone.
- Search looks in the name and note; the two rows of filter chips filter by status (All, Wishing, Achieved, Let go) and by category; sorting offers Recent, Top stars and Progress. Filters and sorting are remembered on this device only and don't change your data.
- Optionally publish a “Wishlist” card: it shows the achieved count, achieved progress, an overview and all unfinished (wishing) wishes (sorted by stars, each with title, stars, category and progress; if there are so many unfinished wishes that the card would exceed its size limit, the rest are summarized in a note); turn on “Enable wish card” in Settings to publish it and turn it off to remove it. The sidebar entry for MyList100 also shows achieved / total.
- Assistants can manage your wishes too through five actions — list, add, update, set status and delete — following the same limits and validation.

## Settings

Open MyList100 under Settings → Plugins in NextTodo:

- Enable wish card: publishes the wishlist summary as a card when on; off by default.
- Wish categories: defaults are To buy, To visit and To learn. Type a new name at the bottom and tap “Add” to add one, or tap “Remove” beside a category to delete it. Removing a category doesn't change existing wishes. Changes apply after you tap “Save”; “Restore defaults” brings back the three default categories only.

Tap “Save” to apply changes — settings are written in one go to avoid frequent storage writes. “Restore defaults” fills in the default (card off) and still needs a tap on “Save”.

## FAQ

- Do wishes appear in my NextTodo tasks? No. MyList100 uses its own plugin storage and never reads or changes your tasks.
- Will I see them on another device? Data lives in plugin storage and syncs with your NextTodo account; filters and sorting are kept on this device only.
- How many wishes can I keep? As many as you like — the wish card lists all unfinished ones.
- Does progress change when I mark a wish achieved? It is set to 100%; restoring it to wishing keeps it at 100%, and you can adjust it in the edit page.
- Does it need network access or permissions? No. The plugin requests no permissions and makes no network calls.
- What happens to old target/saved amounts and links after upgrading? They are converted: saved ÷ target becomes the progress percentage, and old links are dropped; only progress from 0% to 100% is kept.

A community plugin for [NextTodo](https://github.com/JunieXD/NextTodo) by Meng-Yu-Li.