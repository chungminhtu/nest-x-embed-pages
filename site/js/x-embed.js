// X (Twitter) post lookup, straight from the browser.
// Source: FxTwitter `api.fxtwitter.com/status/<id>/vi` (CORS `*`); its
// `translation` is X's own. When X gives none, Google's free translator
// (`translate.googleapis.com`, CORS `*`) fills in the Vietnamese.
// Port of Nest's apps/worker/src/lib/x-embed.ts + packages/ui x-translate.ts.

const X_HOSTS = new Set([
  'x.com', 'www.x.com', 'mobile.x.com',
  'twitter.com', 'www.twitter.com', 'mobile.twitter.com',
]);
const SCREEN_NAME = /^[A-Za-z0-9_]{1,15}$/;
const POST_ID = /^[0-9]{1,20}$/;
const FXTWITTER_ORIGIN = 'https://api.fxtwitter.com';
const TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const TIMEOUT_MS = 10000;
const MAX_MEDIA = 4;
const MAX_TEXT = 4000;
const VIDEO_MAX_BITRATE = 2_500_000;

// Post id of an https X post URL, or null.
export const parseXPostId = (input) => {
  let url;
  try {
    url = new URL(String(input).trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  if (!X_HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  const statusAt = parts.indexOf('status');
  if (statusAt < 1) return null;
  const owner = parts.slice(0, statusAt);
  const ownerOk =
    (owner.length === 1 && SCREEN_NAME.test(owner[0])) ||
    (owner.length === 2 && owner[0] === 'i' && owner[1] === 'web');
  const id = parts[statusAt + 1];
  return ownerOk && id && POST_ID.test(id) ? id : null;
};

const obj = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v : {});
const list = (v) => (Array.isArray(v) ? v.map(obj) : []);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const onHost = (v, origin) =>
  typeof v === 'string' && v.startsWith(origin) && v.length < 600 ? v : null;
const safeImage = (v) => onHost(v, 'https://pbs.twimg.com/');
const safeVideo = (v) => onHost(v, 'https://video.twimg.com/');

const stripArticleLink = (text) =>
  text.replace(/\s*https:\/\/(x|twitter)\.com\/i\/article\/\d+\s*$/i, '').trim();

const pickVideo = (m) => {
  const mp4 = list(m.formats)
    .filter((f) => f.container === 'mp4' && safeVideo(f.url))
    .sort((a, b) => num(a.bitrate) - num(b.bitrate));
  const fit = mp4.filter((f) => num(f.bitrate) <= VIDEO_MAX_BITRATE);
  const chosen = fit[fit.length - 1] ?? mp4[0];
  return chosen ? safeVideo(chosen.url) : safeVideo(m.url);
};

const normalizeMedia = (all) =>
  all
    .map((m) => {
      const kind = ['photo', 'gif', 'video'].includes(m.type) ? m.type : null;
      if (!kind) return null;
      const src = kind === 'photo' ? safeImage(m.url) : pickVideo(m);
      if (!src) return null;
      return {
        kind,
        src,
        poster: kind === 'photo' ? null : safeImage(m.thumbnail_url),
        width: num(m.width),
        height: num(m.height),
      };
    })
    .filter(Boolean)
    .slice(0, MAX_MEDIA);

const normalizeArticle = (raw) => {
  const a = obj(raw);
  const title = str(a.title, 300);
  if (!title) return null;
  return {
    title,
    previewText: str(a.preview_text, 600),
    coverUrl: safeImage(obj(obj(a.cover_media).media_info).original_img_url),
    translatedTitle: null,
    translatedPreview: null,
  };
};

export const normalizeFxPost = (id, raw) => {
  const tweet = obj(obj(raw).tweet);
  if (String(tweet.id ?? '') !== id) return null;
  const author = obj(tweet.author);
  const screenName = str(author.screen_name, 15);
  if (!screenName || !SCREEN_NAME.test(screenName)) return null;
  const translation = obj(tweet.translation);
  const translated = str(translation.text, MAX_TEXT);
  return {
    id,
    url: `https://x.com/${screenName}/status/${id}`,
    text: stripArticleLink(str(tweet.text, MAX_TEXT) ?? ''),
    translated,
    sourceLang: str(translation.source_lang, 10) ?? str(tweet.lang, 10),
    provider: translated ? 'grok' : null,
    createdAt: str(tweet.created_at, 60),
    author: {
      name: str(author.name, 100) ?? screenName,
      screenName,
      avatarUrl: safeImage(author.avatar_url),
      verified: obj(author.verification).verified === true,
    },
    media: normalizeMedia(list(obj(tweet.media).all)),
    article: normalizeArticle(tweet.article),
  };
};

export const translateToVietnamese = async (text) => {
  const body = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: 'vi', dt: 't', q: text.slice(0, 4500) });
  try {
    const res = await fetch(TRANSLATE_URL, {
      method: 'POST',
      body,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const answer = await res.json();
    if (!Array.isArray(answer)) return null;
    const segments = Array.isArray(answer[0]) ? answer[0] : [];
    const words = segments
      .map((s) => (Array.isArray(s) && typeof s[0] === 'string' ? s[0] : ''))
      .join('')
      .trim();
    return words ? { text: words, sourceLang: typeof answer[2] === 'string' ? answer[2] : null } : null;
  } catch {
    return null;
  }
};

export const withVietnamese = async (post) => {
  if (post.sourceLang === 'vi') return post;
  const next = { ...post, article: post.article ? { ...post.article } : null };
  const jobs = [];
  if (!next.translated && next.text) {
    jobs.push(
      translateToVietnamese(next.text).then((a) => {
        if (a && a.sourceLang !== 'vi') {
          next.translated = a.text;
          next.provider = 'google';
          next.sourceLang = next.sourceLang ?? a.sourceLang;
        }
      })
    );
  }
  const article = next.article;
  if (article) {
    for (const [field, target] of [['title', 'translatedTitle'], ['previewText', 'translatedPreview']]) {
      if (article[field] && !article[target]) {
        jobs.push(
          translateToVietnamese(article[field]).then((a) => {
            if (a && a.sourceLang !== 'vi') article[target] = a.text;
          })
        );
      }
    }
  }
  await Promise.all(jobs);
  return next;
};

// Full lookup: FxTwitter → Vietnamese. Throws an Error with a Vietnamese message.
export const fetchXPost = async (url) => {
  const id = parseXPostId(url);
  if (!id) throw new Error('Không phải link bài X hợp lệ (https://x.com/<tên>/status/<id>).');
  let res;
  try {
    res = await fetch(`${FXTWITTER_ORIGIN}/status/${id}/vi`, {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    throw new Error(`Không gọi được FxTwitter: ${e}`);
  }
  if (res.status === 404) throw new Error('Không tìm thấy bài (đã xoá hoặc riêng tư).');
  if (!res.ok) throw new Error(`FxTwitter trả lỗi ${res.status}.`);
  const post = normalizeFxPost(id, await res.json());
  if (!post) throw new Error('FxTwitter trả dữ liệu không đúng bài này.');
  return withVietnamese(post);
};
