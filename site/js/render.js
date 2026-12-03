import { buildXPostCard } from './x-post-card.js';
import { withVietnamese } from './x-embed.js';
import { emptyContent, normalizeContent } from './tree.js';

// content.json = { version: 2, title, updatedAt, tree: [{ id, title, children, blocks }] }
// block = { id, type: 'text', text } | { id, type: 'x', url, post }
// The old flat { title, blocks } file is read as one root node (tree.js).

export { emptyContent, normalizeContent };

export const loadPublishedContent = async () => {
  // Pages caches files ~10 min; the query string skips the CDN copy.
  const res = await fetch(`./content.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) return emptyContent();
  return normalizeContent(await res.json());
};

// Video fallback: video.twimg.com may refuse (403) or the browser may lack the
// codec; then the box says so and links the post on X.
const guardVideos = (card, url) => {
  for (const video of card.querySelectorAll('video[data-embed-video]')) {
    video.addEventListener('error', () => {
      const note = document.createElement('a');
      note.href = url;
      note.target = '_blank';
      note.rel = 'noreferrer';
      note.className = 'video-fallback';
      note.textContent = 'Không phát được video ở đây — xem trên X';
      video.replaceWith(note);
    }, { once: true });
  }
};

const linkOnly = (url) => {
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noreferrer';
  a.className = 'plain-link';
  a.textContent = url;
  return a;
};

export const renderBlock = (block) => {
  const wrap = document.createElement('div');
  wrap.className = `block block-${block.type}`;
  wrap.dataset.blockId = block.id;
  if (block.type === 'text') {
    const p = document.createElement('div');
    p.className = 'text-block';
    p.textContent = block.text;
    wrap.appendChild(p);
    return wrap;
  }
  if (block.type === 'x') {
    if (!block.post) {
      wrap.appendChild(linkOnly(block.url));
      return wrap;
    }
    const card = buildXPostCard(block.post);
    guardVideos(card, block.post.url);
    wrap.appendChild(card);
    // A post saved without Vietnamese gets it now, in the reader's browser.
    if (!block.post.translated && block.post.text && block.post.sourceLang !== 'vi') {
      withVietnamese(block.post).then((post) => {
        if (post.translated) {
          const next = buildXPostCard(post);
          guardVideos(next, post.url);
          card.replaceWith(next);
        }
      });
    }
  }
  return wrap;
};
