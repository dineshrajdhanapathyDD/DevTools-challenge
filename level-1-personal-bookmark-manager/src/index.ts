/**
 * Frontend — src/index.ts
 *
 * Level 1: Personal Bookmark Manager
 *
 * Workshop rules enforced:
 *  ✔ All backend calls go through the typed `bookmarkApi` / `authApi` imports — no fetch()
 *  ✔ No userId sent from the frontend — the backend derives it from the session
 *  ✔ Uses AccountMenuBar for auth UI (sign-in modal + sign-out)
 *  ✔ AuthenticatedContent wraps the bookmark app — signed-out users see nothing
 *  ✔ Handles loading, empty, success, and error states
 *  ✔ Refreshes list after every create and delete
 */
import { bookmarkApi, authApi } from 'aws-blocks';
import { AccountMenuBar, AuthenticatedContent, onAuthChange } from '@aws-blocks/blocks/ui';
import { html, render } from 'lit-html';

// ─── Auth menu bar (top of page) ─────────────────────────────────────────────
// AccountMenuBar renders "👤 username | Sign Out" when signed in,
// or a "Sign In" button that opens the Authenticator modal when signed out.
const menuBarEl = document.getElementById('menu-bar')!;
menuBarEl.appendChild(AccountMenuBar(authApi));

// Show/hide the sign-in prompt based on auth state
onAuthChange(authApi, (user) => {
  const msg = document.getElementById('signInMessage');
  if (msg) msg.style.display = user == null ? '' : 'none';
});

// ─── Bookmark app (shown only when authenticated) ─────────────────────────────
// AuthenticatedContent re-renders whenever auth state changes.
// The factory function runs once per sign-in; the returned element is mounted.
document.getElementById('app')!.appendChild(
  AuthenticatedContent(authApi, (_user) => {
    const container = document.createElement('div');

    // ── State ──────────────────────────────────────────────────────────────
    type Bookmark = {
      userId: string;
      bookmarkId: string;
      url: string;
      title: string;
      tag: string;
      createdAt: number;
    };

    let bookmarkList: Bookmark[] = [];
    let loading = false;
    let loadError: string | null = null;
    let formError: string | null = null;
    let formSuccess = false;

    // ── Data loading ───────────────────────────────────────────────────────
    async function load() {
      loading = true;
      loadError = null;
      redraw();
      try {
        bookmarkList = await bookmarkApi.listBookmarks();
      } catch (e: unknown) {
        loadError = e instanceof Error ? e.message : 'Failed to load bookmarks.';
      } finally {
        loading = false;
        redraw();
      }
    }

    // ── Create ─────────────────────────────────────────────────────────────
    async function addBookmark() {
      const urlInput   = container.querySelector<HTMLInputElement>('#bm-url')!;
      const titleInput = container.querySelector<HTMLInputElement>('#bm-title')!;
      const tagInput   = container.querySelector<HTMLInputElement>('#bm-tag')!;

      const url   = urlInput.value.trim();
      const title = titleInput.value.trim();
      const tag   = tagInput.value.trim();

      // Basic client-side validation
      formError = null;
      formSuccess = false;

      if (!url) { formError = 'URL is required.'; redraw(); return; }
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        formError = 'URL must start with http:// or https://'; redraw(); return;
      }
      if (!title) { formError = 'Title is required.'; redraw(); return; }

      try {
        // Backend call — no userId sent; backend derives it from the session
        await bookmarkApi.createBookmark({ url, title, tag: tag || 'general' });
        urlInput.value   = '';
        titleInput.value = '';
        tagInput.value   = '';
        formSuccess = true;
        await load(); // Refresh the list
      } catch (e: unknown) {
        formError = e instanceof Error ? e.message : 'Failed to save bookmark.';
        redraw();
      }
    }

    // ── Delete ─────────────────────────────────────────────────────────────
    async function removeBookmark(bookmarkId: string) {
      try {
        await bookmarkApi.deleteBookmark(bookmarkId);
        await load(); // Refresh the list
      } catch (e: unknown) {
        loadError = e instanceof Error ? e.message : 'Failed to delete bookmark.';
        redraw();
      }
    }

    // ── Render ─────────────────────────────────────────────────────────────
    function redraw() {
      render(html`
        <!-- ── Add Bookmark Form ─────────────────────────────────── -->
        <section class="bm-form-section">
          <h2>Add Bookmark</h2>
          <div class="bm-form">
            <div class="bm-field">
              <label for="bm-url">URL <span class="required">*</span></label>
              <input
                id="bm-url"
                type="url"
                placeholder="https://example.com"
                @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') addBookmark(); }}
              />
            </div>
            <div class="bm-field">
              <label for="bm-title">Title <span class="required">*</span></label>
              <input
                id="bm-title"
                type="text"
                placeholder="My favourite page"
                @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') addBookmark(); }}
              />
            </div>
            <div class="bm-field">
              <label for="bm-tag">Tag</label>
              <input
                id="bm-tag"
                type="text"
                placeholder="e.g. aws, tutorial, tools"
                @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') addBookmark(); }}
              />
            </div>
            <button class="bm-add-btn" @click=${addBookmark}>Save Bookmark</button>
          </div>

          <!-- Form error state -->
          ${formError ? html`<p class="bm-error" role="alert">⚠ ${formError}</p>` : ''}

          <!-- Form success state -->
          ${formSuccess && !formError ? html`<p class="bm-success" role="status">✓ Bookmark saved!</p>` : ''}
        </section>

        <!-- ── Bookmark List ──────────────────────────────────────── -->
        <section class="bm-list-section">
          <h2>Your Bookmarks</h2>

          <!-- Loading state -->
          ${loading ? html`<p class="bm-loading" aria-live="polite">Loading bookmarks…</p>` : ''}

          <!-- Load error state -->
          ${loadError ? html`<p class="bm-error" role="alert">⚠ ${loadError}</p>` : ''}

          <!-- Empty state -->
          ${!loading && !loadError && bookmarkList.length === 0
            ? html`<p class="bm-empty">No bookmarks yet. Add your first one above!</p>`
            : ''
          }

          <!-- Success state: populated list -->
          ${!loading && bookmarkList.length > 0 ? html`
            <ul class="bm-list">
              ${bookmarkList
                .slice()
                .sort((a, b) => b.createdAt - a.createdAt)   // newest first
                .map(bm => html`
                  <li class="bm-item">
                    <div class="bm-item-body">
                      <a
                        class="bm-url"
                        href=${bm.url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >${bm.title}</a>
                      <span class="bm-tag">${bm.tag}</span>
                      <span class="bm-date">${new Date(bm.createdAt).toLocaleDateString()}</span>
                    </div>
                    <button
                      class="bm-delete-btn"
                      aria-label="Delete bookmark: ${bm.title}"
                      @click=${() => removeBookmark(bm.bookmarkId)}
                    >Delete</button>
                  </li>
                `)
              }
            </ul>
            <p class="bm-count">${bookmarkList.length} bookmark${bookmarkList.length === 1 ? '' : 's'}</p>
          ` : ''}
        </section>
      `, container);
    }

    // Initial load
    load();
    return container;
  })
);
