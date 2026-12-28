// Fills the local stack with the made-up trips and leaves Ana's first link.
import { sql } from './lib.mjs';
import './make-old-files.mjs';
import { readFolder, toSql } from '../copy/copy.mjs';
import { writeFileSync } from 'node:fs';
sql(`delete from auth.users; delete from public.trips; delete from private.settings`);
sql(toSql(readFolder(new URL('./old-files/', import.meta.url).pathname), 'ana'));
writeFileSync((process.env.SHOTS || '/tmp/shots') + '/seed.json', JSON.stringify({ first: sql(`select private.first_invite('trip-test-2027', 'ana')`) }));
