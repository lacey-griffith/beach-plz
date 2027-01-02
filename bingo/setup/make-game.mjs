// Prints the SQL that makes one game, with a fresh secret key.
//   node make-game.mjs "Theme name" sayings.txt [palette] [free square words]
// The link to send is the site's address with #<key> on the end.
// The output holds the key and the sayings: run it, don't publish it.
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
const [name, file, palette = 'sanctuary', free = 'Free'] = process.argv.slice(2);
if (!name || !file) { console.error('usage: node make-game.mjs "Theme name" sayings.txt [palette] [free]'); process.exit(1); }
const q = s => `'${String(s).replace(/'/g, "''")}'`;
const key = process.env.BINGO_KEY || randomBytes(16).toString('base64url');
const seen = new Set();
const sayings = fs.readFileSync(file, 'utf8').split('\n').map(s => s.trim().replace(/\s+/g, ' '))
  .filter(s => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()));
const long = sayings.filter(s => [...s].length > 80);
if (long.length) { console.error('Over 80 characters:\n' + long.join('\n')); process.exit(1); }
console.log(`with r as (insert into bingo.rooms (key) values (${q(key)}) returning id),
t as (insert into bingo.themes (room_id, name, palette, free_text) select id, ${q(name)}, ${q(palette)}, ${q(free)} from r returning id)
${sayings.length ? `, s as (insert into bingo.sayings (theme_id, text) select t.id, x.s from t, unnest(array[${sayings.map(q).join(', ')}]) with ordinality x(s, o) order by x.o returning id)` : ''}
select (select count(*) from r) as games;
update bingo.rooms set theme_id = (select min(id) from bingo.themes where room_id = bingo.rooms.id) where key = ${q(key)};`);
console.error(`key: ${key}\nsayings: ${sayings.length}`);
