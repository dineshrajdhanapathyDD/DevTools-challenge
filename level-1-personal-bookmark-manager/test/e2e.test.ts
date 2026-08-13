/**
 * End-to-end tests — Level 1 Personal Bookmark Manager
 *
 * Demonstrates every workshop privacy/persistence check:
 *
 *   ✓ signed-out requests fail
 *   ✓ User A sees only own bookmarks
 *   ✓ User B sees only own bookmarks
 *   ✓ refresh keeps data  (restart keeps data is a manual check)
 *   ✓ User B cannot delete User A's bookmark
 *
 * Run:  npm run test:e2e
 */
import { test } from 'node:test';
import assert from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout } from 'node:timers/promises';
import { installCookieJar, isServerRunning } from '@aws-blocks/blocks/utils';
import type { bookmarkApi as BookmarkApiType, authApi as AuthApiType } from 'aws-blocks';

// Install cookie jar so Node's fetch persists session cookies between calls.
installCookieJar();

let server: ChildProcess | null = null;
let bookmarkApi: typeof BookmarkApiType;
let authApi: typeof AuthApiType;

// ─── Setup (don't touch) ─────────────────────────────────────────────────────

test.before(async () => {
  if (!await isServerRunning()) {
    server = spawn('npm', ['run', 'dev:server'], {
      cwd: process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
      env: { ...process.env, NODE_OPTIONS: '' },
    });
    server.unref();
    await setTimeout(2000);
  }

  const mod = await import('aws-blocks');
  bookmarkApi = mod.bookmarkApi;
  authApi = mod.authApi;

  // Wait for server readiness
  for (let i = 0; i < 30; i++) {
    try {
      await authApi.getAuthState();
      return;
    } catch {
      await setTimeout(1000);
    }
  }
  throw new Error('Dev server did not become ready within 30s');
});

test.after(() => {
  if (server?.pid) {
    try { process.kill(-server.pid, 'SIGTERM'); } catch {}
  }
});

// ─── Auth ─────────────────────────────────────────────────────────────────────

test('auth: starts signed out', async () => {
  const state = await authApi.getAuthState();
  assert.strictEqual(state.state, 'signedOut');
});

test('auth: sign up creates account and signs in', async () => {
  const state = await authApi.setAuthState({
    action: 'signUp',
    username: 'usera@example.com',
    password: 'Password1!',
  });
  assert.strictEqual(state.state, 'signedIn');
  assert.strictEqual(state.user?.username, 'usera@example.com');
});

// ─── Signed-out access is rejected ───────────────────────────────────────────

test('security: signed-out request is rejected', async () => {
  // Sign out first
  await authApi.setAuthState({ action: 'signOut' });

  await assert.rejects(
    () => bookmarkApi.listBookmarks(),
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      return msg.includes('Authentication') || msg.includes('Session') || msg.includes('401');
    },
  );
});

// ─── User A bookmarks ─────────────────────────────────────────────────────────

test('userA: create bookmark', async () => {
  // Sign in as User A
  await authApi.setAuthState({
    action: 'signIn',
    username: 'usera@example.com',
    password: 'Password1!',
  });

  const bm = await bookmarkApi.createBookmark({
    url: 'https://aws.amazon.com',
    title: 'AWS Homepage',
    tag: 'aws',
  });

  assert.strictEqual(bm.url, 'https://aws.amazon.com');
  assert.strictEqual(bm.title, 'AWS Homepage');
  assert.strictEqual(bm.tag, 'aws');
  assert.ok(bm.bookmarkId, 'bookmarkId must be server-generated');
  assert.ok(bm.createdAt, 'createdAt must be server-generated');
  // userId must equal the authenticated user — never from the frontend
  assert.strictEqual(bm.userId, 'usera@example.com');
});

test('userA: list shows only own bookmarks', async () => {
  const list = await bookmarkApi.listBookmarks();
  assert.ok(list.length >= 1, 'User A should have at least one bookmark');
  assert.ok(
    list.every(b => b.userId === 'usera@example.com'),
    'All bookmarks must belong to User A',
  );
});

// ─── User B isolation ────────────────────────────────────────────────────────

test('userB: sign up and list is empty (cannot see User A bookmarks)', async () => {
  // Sign out User A
  await authApi.setAuthState({ action: 'signOut' });

  // Sign up User B
  await authApi.setAuthState({
    action: 'signUp',
    username: 'userb@example.com',
    password: 'Password2!',
  });

  const list = await bookmarkApi.listBookmarks();
  assert.strictEqual(list.length, 0, 'User B must start with an empty list');
});

test('userB: create own bookmark', async () => {
  const bm = await bookmarkApi.createBookmark({
    url: 'https://docs.aws.amazon.com',
    title: 'AWS Docs',
    tag: 'docs',
  });
  assert.strictEqual(bm.userId, 'userb@example.com');
});

// ─── Ownership enforcement on delete ─────────────────────────────────────────

test('security: userB cannot delete userA bookmark', async () => {
  // User B is signed in. Get User A's bookmarkId by signing in as A first.
  await authApi.setAuthState({ action: 'signOut' });
  await authApi.setAuthState({
    action: 'signIn',
    username: 'usera@example.com',
    password: 'Password1!',
  });
  const userABookmarks = await bookmarkApi.listBookmarks();
  assert.ok(userABookmarks.length >= 1, 'User A must have at least one bookmark');
  const userABookmarkId = userABookmarks[0].bookmarkId;

  // Switch to User B
  await authApi.setAuthState({ action: 'signOut' });
  await authApi.setAuthState({
    action: 'signIn',
    username: 'userb@example.com',
    password: 'Password2!',
  });

  // Attempt to delete User A's bookmark using User B's session.
  // The backend builds the delete key as { userId: userB, bookmarkId } —
  // the item won't be found because the partition key won't match.
  // This should either return success (no-op — item not in User B's partition)
  // or throw. Either way, User A's data must be intact.
  try {
    await bookmarkApi.deleteBookmark(userABookmarkId);
  } catch {
    // Throwing is also acceptable
  }

  // Verify User A's bookmark still exists
  await authApi.setAuthState({ action: 'signOut' });
  await authApi.setAuthState({
    action: 'signIn',
    username: 'usera@example.com',
    password: 'Password1!',
  });
  const afterList = await bookmarkApi.listBookmarks();
  assert.ok(
    afterList.some(b => b.bookmarkId === userABookmarkId),
    'User A bookmark must still exist after User B attempted deletion',
  );
});

// ─── Delete own bookmark ─────────────────────────────────────────────────────

test('userA: delete own bookmark', async () => {
  const before = await bookmarkApi.listBookmarks();
  const target = before[0];
  const result = await bookmarkApi.deleteBookmark(target.bookmarkId);
  assert.strictEqual(result.success, true);

  const after = await bookmarkApi.listBookmarks();
  assert.ok(
    !after.some(b => b.bookmarkId === target.bookmarkId),
    'Bookmark must be gone after deletion',
  );
});
