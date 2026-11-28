import { getContent } from '../../lib/db.js';
import { json } from '../../lib/util.js';

export async function onRequestGet({ env }) {
  return json(await getContent(env.DB));
}
