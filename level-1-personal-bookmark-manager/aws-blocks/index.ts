/**
 * Backend — aws-blocks/index.ts
 *
 * Level 1: Personal Bookmark Manager
 *
 * Workshop rules enforced:
 *  ✔ Every protected method calls auth.requireAuth(context)
 *  ✔ userId is always derived from the authenticated session — never from the frontend
 *  ✔ Persistence through DistributedTable only — no arrays, no JSON files, no local DB
 *  ✔ bookmarkId and createdAt are generated on the backend
 *  ✔ Delete combines authenticated userId + bookmarkId (ownership enforced)
 *  ✔ Block IDs are stable: scope='bookmark-app', auth='auth', table='bookmarks', api='api'
 *  ✔ Every ApiNamespace exported from this file
 */
import { ApiNamespace, Scope, AuthBasic, DistributedTable } from '@aws-blocks/blocks';
import { z } from 'zod';

// ─── Scope ───────────────────────────────────────────────────────────────────
// Stable ID — never rename; local .bb-data/ is keyed to this.
const scope = new Scope('bookmark-app');

// ─── Auth ─────────────────────────────────────────────────────────────────────
// AuthBasic: username/password, signed JWT sessions, local mock.
// crossDomain: false — frontend and API served from same origin via dev proxy.
const auth = new AuthBasic(scope, 'auth', {
  passwordPolicy: { minLength: 8 },
  crossDomain: process.env.BLOCKS_SANDBOX === 'true',
});

// Export the state-machine API so the frontend Authenticator component works.
export const authApi = auth.createApi();

// ─── Bookmark schema (Zod) ───────────────────────────────────────────────────
// All fields required by the workshop spec.
const bookmarkSchema = z.object({
  userId:     z.string(),  // partition key — server-derived owner
  bookmarkId: z.string(),  // sort key     — server-generated UUID
  url:        z.string().url(),
  title:      z.string().min(1),
  tag:        z.string(),
  createdAt:  z.number(),  // Unix ms timestamp — server-generated
});

// ─── DistributedTable ────────────────────────────────────────────────────────
// Stable ID 'bookmarks'. Local data lives in .bb-data/ and survives restarts.
// Partition key: userId  →  each user's bookmarks are isolated.
// Sort key:      bookmarkId  →  unique within a user's partition.
const bookmarks = new DistributedTable(scope, 'bookmarks', {
  schema: bookmarkSchema,
  key: { partitionKey: 'userId', sortKey: 'bookmarkId' },
});

// ─── API ──────────────────────────────────────────────────────────────────────
// Three methods only, as specified.  Every method:
//   1. calls auth.requireAuth(context)  — rejects unauthenticated callers
//   2. derives userId from the session  — never trusts the frontend
//   3. uses DistributedTable for all persistence
export const bookmarkApi = new ApiNamespace(scope, 'api', (context) => ({

  /**
   * Create a new bookmark.
   * Input validated against the Zod schema (url, title, tag).
   * bookmarkId and createdAt are generated here — frontend sends none.
   */
  async createBookmark(input: { url: string; title: string; tag: string }) {
    // 1. Require auth — throws 401 if not signed in
    const user = await auth.requireAuth(context);

    // 2. Derive owner from session
    const userId = user.username;

    // 3. Generate server-side fields
    const bookmarkId = crypto.randomUUID();
    const createdAt  = Date.now();

    // 4. Build the full record and validate through the schema via DistributedTable.put
    const record = bookmarkSchema.parse({ userId, bookmarkId, ...input, createdAt });
    await bookmarks.put(record);

    return record;
  },

  /**
   * List all bookmarks for the authenticated user.
   * Queries only the caller's partition — other users' records are never returned.
   */
  async listBookmarks() {
    // 1. Require auth
    const user = await auth.requireAuth(context);

    // 2. Derive owner
    const userId = user.username;

    // 3. Query only the caller's partition (server-derived key, not from frontend)
    return await Array.fromAsync(
      bookmarks.query({ where: { userId: { equals: userId } } })
    );
  },

  /**
   * Delete a bookmark by ID.
   * Ownership is enforced: the key is built from authenticated userId + bookmarkId.
   * A user cannot delete another user's bookmark even if they know the bookmarkId,
   * because the partition key (userId) will not match.
   */
  async deleteBookmark(bookmarkId: string) {
    // 1. Require auth
    const user = await auth.requireAuth(context);

    // 2. Derive owner
    const userId = user.username;

    // 3. Delete only if the item belongs to this user (composite key enforces ownership)
    await bookmarks.delete({ userId, bookmarkId });

    return { success: true };
  },

}));
