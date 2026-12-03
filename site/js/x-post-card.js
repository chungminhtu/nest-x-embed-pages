
// Copied from Nest packages/ui/src/editor/editorjs/x-post-card.ts (TS → JS).
// The X post card of the embed block (editor and read-only renderer):
// author, "Được dịch từ …", the Vietnamese text, photos/video, an Article's
// cover/title/preview, time, and the link to the post. Every author-supplied
// string goes in through textContent (never as HTML).

const LANGUAGE_NAMES = {
  en: 'Tiếng Anh',
  zh: 'Tiếng Trung',
  ja: 'Tiếng Nhật',
  ko: 'Tiếng Hàn',
  fr: 'Tiếng Pháp',
  de: 'Tiếng Đức',
  es: 'Tiếng Tây Ban Nha',
  pt: 'Tiếng Bồ Đào Nha',
  ru: 'Tiếng Nga',
  it: 'Tiếng Ý',
  th: 'Tiếng Thái',
  id: 'Tiếng Indonesia',
  hi: 'Tiếng Hindi',
  ar: 'Tiếng Ả Rập',
  tr: 'Tiếng Thổ Nhĩ Kỳ',
};

export const translatedFromLabel = (lang) => {
  const base = (lang ?? '').toLowerCase().split('-')[0] ?? '';
  return `Được dịch từ ${LANGUAGE_NAMES[base] ?? (base ? base.toUpperCase() : 'ngôn ngữ khác')}`;
};

// "15:23 · 1 thg 12, 2026"
export const formatPostTime = (value) => {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const time = date.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const day = date.toLocaleDateString('vi-VN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${time} · ${day}`;
};

const el = (tag, style, text) => {
  const node = document.createElement(tag);
  Object.assign(node.style, style);
  if (text != null) {
    node.textContent = text;
  }
  return node;
};

const VERIFIED_SVG =
  '<svg viewBox="0 0 22 22" width="18" height="18" aria-label="Đã xác minh" role="img"><path fill="#1d9bf0" d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.438 1.69-.882.445-.47.749-1.055.878-1.688.13-.633.08-1.29-.144-1.896.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816zM9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"/></svg>';

const mediaBox = (post) => {
  if (post.media.length === 0) {
    return null;
  }
  const many = post.media.length > 1;
  const box = el('div', {
    display: 'grid',
    gridTemplateColumns: many ? '1fr 1fr' : '1fr',
    gap: '4px',
    marginTop: '12px',
    borderRadius: '14px',
    overflow: 'hidden',
    border: '1px solid #e5e7eb',
  });
  box.dataset.embedMedia = '';
  for (const media of post.media) {
    const ratio =
      media.width > 0 && media.height > 0
        ? `${media.width} / ${media.height}`
        : '16 / 9';
    if (media.kind === 'photo') {
      const img = el('img', {
        display: 'block',
        width: '100%',
        aspectRatio: many ? '1 / 1' : ratio,
        maxHeight: '520px',
        objectFit: 'cover',
        background: '#f3f4f6',
      });
      img.src = media.src;
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.dataset.embedPhoto = '';
      box.appendChild(img);
      continue;
    }
    const video = el('video', {
      display: 'block',
      width: '100%',
      aspectRatio: ratio,
      maxHeight: '520px',
      background: '#000',
    });
    video.src = media.src;
    if (media.poster) {
      video.poster = media.poster;
    }
    video.preload = 'metadata';
    video.playsInline = true;
    if (media.kind === 'gif') {
      video.autoplay = true;
      video.loop = true;
      video.muted = true;
    } else {
      video.controls = true;
    }
    video.dataset.embedVideo = '';
    box.appendChild(video);
  }
  return box;
};

const articleBox = (post) => {
  const article = post.article;
  if (!article) {
    return null;
  }
  const box = el('div', {
    marginTop: '12px',
    border: '1px solid #e5e7eb',
    borderRadius: '14px',
    overflow: 'hidden',
  });
  if (article.coverUrl) {
    const cover = el('img', {
      display: 'block',
      width: '100%',
      aspectRatio: '5 / 2',
      objectFit: 'cover',
      background: '#f3f4f6',
    });
    cover.src = article.coverUrl;
    cover.alt = '';
    cover.referrerPolicy = 'no-referrer';
    cover.dataset.embedCover = '';
    box.appendChild(cover);
  }
  const body = el('div', { padding: '12px 14px' });
  const title = el(
    'div',
    { fontSize: '17px', fontWeight: '700', lineHeight: '1.35' },
    article.translatedTitle ?? article.title
  );
  title.dataset.embedTitle = '';
  body.appendChild(title);
  const previewText = article.translatedPreview ?? article.previewText;
  if (previewText) {
    const preview = el(
      'div',
      {
        marginTop: '6px',
        fontSize: '14px',
        lineHeight: '1.5',
        color: '#536471',
        display: '-webkit-box',
        webkitLineClamp: '3',
        webkitBoxOrient: 'vertical',
        overflow: 'hidden',
        whiteSpace: 'pre-line',
      },
      previewText
    );
    preview.dataset.embedPreview = '';
    body.appendChild(preview);
  }
  box.appendChild(body);
  return box;
};

// Wide card (the editor column is wide): text on the left, media on the
// right. Narrow: one column, media between the text and the time. A
// container query, so it follows the card's own width, not the window's.
const LAYOUT_CSS = `
.colanode-embed-post { container-type: inline-size; }
.x-post-grid { display: grid; grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "top" "side" "bottom"; }
.x-post-top { grid-area: top; min-width: 0; }
.x-post-side { grid-area: side; min-width: 0; }
.x-post-bottom { grid-area: bottom; min-width: 0; }
@container (min-width: 720px) {
  .x-post-grid.x-post-has-side { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
    grid-template-rows: auto 1fr; column-gap: 24px;
    grid-template-areas: "top side" "bottom side"; }
  .x-post-has-side .x-post-side > :first-child { margin-top: 0; }
  .x-post-has-side [data-embed-media] video,
  .x-post-has-side [data-embed-media] img { max-height: min(75vh, 720px); }
}`;

const ensureLayoutCss = () => {
  if (typeof document === 'undefined' || document.getElementById('x-post-card-css')) {
    return;
  }
  const style = document.createElement('style');
  style.id = 'x-post-card-css';
  style.textContent = LAYOUT_CSS;
  document.head.appendChild(style);
};

export const buildXPostCard = (post) => {
  ensureLayoutCss();
  const card = el('div', {
    display: 'block',
    padding: '16px',
    border: '1px solid #e5e7eb',
    borderRadius: '16px',
    // A white surface in both themes, so the text color is fixed.
    background: 'white',
    color: '#0f1419',
    fontSize: '15px',
    lineHeight: '1.5',
  });
  card.className = 'colanode-embed-card colanode-embed-post';
  card.dataset.embedKind = post.article ? 'article' : 'post';
  const grid = el('div', {});
  grid.className = 'x-post-grid';
  const top = el('div', {});
  top.className = 'x-post-top';
  const side = el('div', {});
  side.className = 'x-post-side';
  const bottom = el('div', {});
  bottom.className = 'x-post-bottom';

  // author
  const head = el('div', {
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  });
  if (post.author.avatarUrl) {
    const avatar = el('img', {
      width: '40px',
      height: '40px',
      borderRadius: '9999px',
      flex: 'none',
      objectFit: 'cover',
    });
    avatar.src = post.author.avatarUrl;
    avatar.alt = '';
    avatar.referrerPolicy = 'no-referrer';
    head.appendChild(avatar);
  }
  const names = el('div', { minWidth: '0', lineHeight: '1.25' });
  const nameRow = el('div', {
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
  });
  nameRow.appendChild(el('span', { fontWeight: '700' }, post.author.name));
  if (post.author.verified) {
    const badge = el('span', { display: 'inline-flex' });
    badge.innerHTML = VERIFIED_SVG;
    nameRow.appendChild(badge);
  }
  names.appendChild(nameRow);
  names.appendChild(
    el(
      'div',
      { color: '#536471', fontSize: '14px' },
      `@${post.author.screenName}`
    )
  );
  head.appendChild(names);
  top.appendChild(head);

  // text, Vietnamese first
  const translated = post.translated;
  if (translated) {
    const from = el(
      'div',
      { marginTop: '12px', color: '#536471', fontSize: '13px' },
      translatedFromLabel(post.sourceLang)
    );
    from.dataset.embedTranslatedFrom = post.provider ?? '';
    top.appendChild(from);
  }
  const body = translated ?? post.text;
  if (body) {
    const text = el(
      'div',
      {
        marginTop: translated ? '4px' : '12px',
        whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere',
      },
      body
    );
    text.dataset.embedText = '';
    top.appendChild(text);
  }

  const media = mediaBox(post);
  if (media) {
    side.appendChild(media);
  }
  const article = articleBox(post);
  if (article) {
    side.appendChild(article);
  }

  const time = formatPostTime(post.createdAt);
  if (time) {
    const t = el(
      'div',
      { marginTop: '12px', color: '#536471', fontSize: '14px' },
      time
    );
    t.dataset.embedDate = '';
    bottom.appendChild(t);
  }

  const foot = el('div', {
    marginTop: '12px',
    paddingTop: '12px',
    borderTop: '1px solid #eff3f4',
    fontSize: '14px',
  });
  foot.appendChild(el('div', { fontWeight: '700' }, 'Xem bài gốc:'));
  const link = el(
    'a',
    { color: '#1d9bf0', textDecoration: 'none', overflowWrap: 'anywhere' },
    post.url
  );
  link.href = post.url;
  link.target = '_blank';
  link.rel = 'noreferrer';
  link.dataset.embedLink = '';
  foot.appendChild(link);
  bottom.appendChild(foot);
  grid.append(top, side, bottom);
  if (side.childElementCount > 0) {
    grid.classList.add('x-post-has-side');
  }
  card.appendChild(grid);
  return card;
};
