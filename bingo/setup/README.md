# Family bingo

A bingo game for the phones in one family. It shares this site and this
database with Beach Please, and uses nothing of Beach Please's.

- **The page** is the `bingo/` folder: plain HTML, CSS and JavaScript, no build step.
- **The data** is in its own `bingo` schema, set up by `bingo.sql`. The public API can't see that schema. Phones go through the `public.bingo_*` functions, and each one asks for the game's secret key.
- **A new game** is made with `make-game.mjs`. It prints SQL to run and a key. The link is the page's address, then `#`, then the key. Never commit a key or anybody's sayings.
- **To remove it**, run `remove.sql` and delete this folder.

Anyone with a game's link can play and change its squares. Games can't be listed or guessed.

Typefaces: Fredoka (SIL Open Font License) and Permanent Marker (Apache License 2.0). QR code: qrcode-generator (MIT).
