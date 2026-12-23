import { fetchRandom, imageUrl } from './api.js';
import { rollDice } from './dice.js';
import { toggleFav } from './favorites.js';
import { addComic, luckyComic } from './library.js';
import { read } from './reader.js';
import { navigate } from './router.js';
import {
  downloadStrip, paintShare, shareSaves, shareStrip, toast, warmShare,
} from './share.js';
import {
  comicTitle, faceHtml, favKey, isFav, paint, paintFav, persist, state, stripLabel,
} from './state.js';
import { initSuggestions, renderSuggestions } from './suggestions.js';
import { openViewer } from './viewer.js';
import {
  $, $$, currentView, esc, formatDate, motion,
} from './util.js';

const BATCH = 4;
const AHEAD_PX = 1500;
const EMPTY_RETRY_MS = 15000;
const MIN_PAUSE_S = 5;
const LUCKY_TRIES = 4;

const feed = {
  loading: false, deck: [], only: null, generation: 0, resumeAt: 0, timer: null,
};

function feedPool() {
  if (feed.only && state.selected.includes(feed.only)) return [feed.only];
  return state.selected.filter((ep) => !state.muted.has(ep));
}

function drawFromDeck() {
  if (!feed.deck.length) {
    feed.deck = [...feedPool()];
    for (let i = feed.deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [feed.deck[i], feed.deck[j]] = [feed.deck[j], feed.deck[i]];
    }
  }
  return feed.deck.pop();
}

function showOnly(ep) {
  feed.only = ep;
  renderFeedFilter();
  resetFeed();
}

function pillEl(ep) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = ep ? 'filter-pill' : 'filter-pill only-text';
  if (ep) b.dataset.ep = ep;
  b.classList.toggle('is-muted', state.muted.has(ep));
  b.setAttribute('aria-pressed', String(feed.only === ep));
  b.innerHTML = ep ? `${faceHtml(ep)}${esc(comicTitle(ep))}` : 'Everything';
  b.onclick = () => showOnly(ep);
  return b;
}

function unmutePillEl() {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'filter-pill only-text';
  b.textContent = `Unmute ${state.muted.size}`;
  b.onclick = unmuteAll;
  return b;
}

function lineupEl(ep) {
  const el = document.createElement('div');
  el.className = 'lineup-row';
  const name = document.createElement('button');
  name.type = 'button';
  name.className = 'lineup-name';
  name.setAttribute('aria-pressed', String(feed.only === ep));
  name.innerHTML = ep ? `${faceHtml(ep)}<span>${esc(comicTitle(ep))}</span>` : '<span>Everything</span>';
  name.onclick = () => {
    showOnly(ep);
    $(ep ? `.lineup-row[data-ep="${CSS.escape(ep)}"] .lineup-name` : '.lineup-name').focus();
  };
  el.append(name);
  if (!ep) return el;
  el.dataset.ep = ep;
  const muted = state.muted.has(ep);
  el.classList.toggle('is-muted', muted);
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'lineup-toggle';
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', String(!muted));
  toggle.setAttribute('aria-label', `Show ${comicTitle(ep)} in the feed`);
  toggle.title = muted ? 'Unmute in the feed' : 'Mute in the feed';
  toggle.innerHTML = '<svg class="i"><use href="#i-check"/></svg>';
  toggle.onclick = () => {
    setMuted(ep, !muted);
    $(`.lineup-row[data-ep="${CSS.escape(ep)}"] .lineup-toggle`).focus();
  };
  el.append(toggle);
  return el;
}

export function renderFeedFilter() {
  if (!state.selected.includes(feed.only)) feed.only = null;
  const none = !state.selected.length;
  const choices = state.selected.length > 1 ? [null, ...state.selected] : [];
  $('#feedFilterWrap').hidden = none;
  $('#feedFilter').replaceChildren(
    ...(state.muted.size ? [unmutePillEl()] : []),
    ...choices.map(pillEl),
  );
  $('#feedLineup').hidden = none;
  $('#lineup').replaceChildren(...(choices.length ? choices : state.selected).map(lineupEl));
  renderSuggestions();
}

function dealIn(ep) {
  if (!feedPool().includes(ep) || feed.deck.includes(ep)) return;
  feed.deck.splice(Math.floor(Math.random() * (feed.deck.length + 1)), 0, ep);
}

function lineupChanged() {
  const pool = feedPool();
  feed.deck = feed.deck.filter((ep) => pool.includes(ep));
  $$('#feedList .post:not([data-lucky])').forEach((post) => {
    if (!pool.includes(post.dataset.ep) && post.getBoundingClientRect().top > innerHeight) post.remove();
  });
  renderFeedFilter();
  syncEmpty();
  if (nearEnd()) loadFeedBatch();
}

function setMuted(ep, muted) {
  if (muted) state.muted.add(ep);
  else state.muted.delete(ep);
  persist('muted', [...state.muted]);
  if (!muted) dealIn(ep);
  lineupChanged();
}

function unmuteAll() {
  const muted = [...state.muted];
  state.muted.clear();
  persist('muted', []);
  muted.forEach(dealIn);
  lineupChanged();
}

function addToFeed(ep) {
  addComic(ep);
  dealIn(ep);
  lineupChanged();
  $('#lineup').scrollTop = $('#lineup').scrollHeight;
  $('#feedFilter').scrollLeft = $('#feedFilter').scrollWidth;
  $$(`#lineup [data-ep="${CSS.escape(ep)}"], #feedFilter [data-ep="${CSS.escape(ep)}"]`)
    .forEach((el) => el.classList.add('is-added'));
}

function syncEmpty() {
  $('#feedEmpty').hidden = state.selected.length > 0;
  $('#feedMuted').hidden = !state.selected.length || feedPool().length > 0;
}

function postEl(ep) {
  const el = document.createElement('article');
  el.className = 'post';
  el.dataset.ep = ep;
  el.innerHTML = `
    <header class="post-head">
      ${faceHtml(ep)}
      <div class="post-meta">
        <h2 class="letter">${esc(comicTitle(ep))}</h2>
        <span class="post-date">&nbsp;</span>
      </div>
      <div class="post-actions"></div>
    </header>
    <div class="post-strip"><div class="dots"></div></div>`;
  return el;
}

function fillPost(el, strip) {
  $('.post-date', el).textContent = stripLabel(strip, 'long');
  const actions = $('.post-actions', el);
  const unpicked = !state.selected.includes(strip.endpoint);
  actions.innerHTML = `
    ${unpicked ? '<button class="btn btn-outline btn-sm" type="button" data-add aria-label="Add to your comics"><svg class="i"><use href="#i-plus"/></svg><span>Add comic</span></button>' : ''}
    <button class="btn btn-round" type="button" data-fav="${esc(favKey(strip))}"><svg class="i"><use href="#i-heart"/></svg></button>
    <button class="btn btn-round" type="button" data-download aria-label="Download strip"><svg class="i"><use href="#i-download"/></svg></button>
    <button class="btn btn-round" type="button" data-share><svg class="i"><use href="#i-share"/></svg></button>
    <button class="btn btn-round" type="button" data-read aria-label="Open in the reader"><svg class="i"><use href="#i-right"/></svg></button>`;
  const addBtn = $('[data-add]', actions);
  if (addBtn) {
    addBtn.onclick = () => {
      addToFeed(strip.endpoint);
      addBtn.remove();
    };
  }
  const favBtn = $('[data-fav]', actions);
  favBtn.onclick = () => toggleFav(strip);
  const downloadBtn = $('[data-download]', actions);
  downloadBtn.hidden = shareSaves();
  downloadBtn.onclick = () => downloadStrip(strip);
  const shareBtn = $('[data-share]', actions);
  paintShare(shareBtn);
  shareBtn.onpointerdown = () => warmShare(strip);
  shareBtn.onclick = () => shareStrip(strip);
  $('[data-read]', actions).onclick = () => {
    navigate('/');
    read(strip.endpoint, strip.date);
  };
  paintFav(favBtn, isFav(strip));
  const img = new Image();
  img.alt = `${comicTitle(strip.endpoint)}, ${formatDate(strip.date)}`;
  img.draggable = false;
  img.onclick = () => openViewer(strip);
  img.onload = () => $('.post-strip', el).replaceChildren(img);
  img.onerror = () => el.remove();
  img.src = imageUrl(strip);
}

const nearEnd = () => $('#feedEnd').getBoundingClientRect().top < innerHeight + AHEAD_PX;

function showNote(text) {
  const note = $('#feedNote');
  note.textContent = text;
  note.hidden = !text;
}

function clearPause() {
  clearTimeout(feed.timer);
  feed.resumeAt = 0;
  showNote('');
}

function pauseFeed(ms, message) {
  feed.resumeAt = Date.now() + ms;
  showNote(message);
  clearTimeout(feed.timer);
  feed.timer = setTimeout(() => {
    clearPause();
    if (currentView() === 'feed' && nearEnd()) loadFeedBatch();
  }, ms);
}

// Strips load one at a time: parallel requests are what trip GoComics' rate limit.
export async function loadFeedBatch() {
  if (feed.loading || !feedPool().length || Date.now() < feed.resumeAt) return;
  feed.loading = true;
  const generation = feed.generation;
  let loaded = 0;
  for (let i = 0; i < BATCH; i++) {
    const ep = drawFromDeck();
    if (!ep) break;
    const el = postEl(ep);
    $('#feedList').append(el);
    try {
      const strip = await fetchRandom(el.dataset.ep);
      if (generation !== feed.generation) return;
      fillPost(el, strip);
      loaded++;
    } catch (err) {
      if (generation !== feed.generation) return;
      el.remove();
      if (err.status === 503) {
        pauseFeed(
          Math.max(err.retryAfter, MIN_PAUSE_S) * 1000,
          'GoComics is limiting requests. More strips in a minute.',
        );
        break;
      }
    }
  }
  feed.loading = false;
  if (feed.resumeAt || !feedPool().length) return;
  if (!loaded) {
    pauseFeed(EMPTY_RETRY_MS, 'These strips didn\'t load. Trying again in a few seconds.');
    return;
  }
  // The observer only fires on intersection changes, so a short batch would otherwise stall.
  if (currentView() === 'feed' && nearEnd()) loadFeedBatch();
}

export function resetFeed() {
  feed.generation++;
  feed.loading = false;
  feed.deck = [];
  clearPause();
  $('#feedList').replaceChildren();
  syncEmpty();
  loadFeedBatch();
}

async function luckyStrip(ep) {
  const strip = await fetchRandom(ep);
  const img = new Image();
  img.src = imageUrl(strip);
  await img.decode();
  return strip;
}

function readingPost() {
  return [...$$('#feedList .post')].findLast((p) => p.getBoundingClientRect().top < innerHeight / 2);
}

async function feedLucky() {
  const buttons = $$('[data-action="feed-lucky"]');
  if (buttons[0].disabled) return;
  let comic = luckyComic();
  if (!comic) return;
  buttons.forEach((b) => { b.disabled = true; });
  const roll = rollDice(buttons);
  const place = (ep) => {
    const el = postEl(ep);
    el.dataset.lucky = '';
    paint(el, ep);
    return el;
  };
  let el = place(comic.endpoint);
  const after = readingPost();
  if (after) after.after(el);
  else $('#feedList').prepend(el);
  el.scrollIntoView({ block: 'center', behavior: motion() });
  let problem = 'No luck this time. Try again.';
  for (let i = 0; i < LUCKY_TRIES && el.isConnected; i++) {
    try {
      const strip = await luckyStrip(comic.endpoint);
      await roll.rolled;
      fillPost(el, strip);
      el.classList.add('lucky');
      problem = '';
      break;
    } catch (err) {
      if (err.status === 503) {
        problem = 'GoComics is limiting requests. Try your luck in a minute.';
        break;
      }
      comic = luckyComic();
      const next = place(comic.endpoint);
      el.replaceWith(next);
      el = next;
    }
  }
  await roll.rolled;
  roll.land();
  if (problem && el.isConnected) {
    el.remove();
    toast(problem);
  }
  buttons.forEach((b) => { b.disabled = false; });
}

export function initFeed() {
  $$('[data-action="feed-lucky"]').forEach((b) => { b.onclick = feedLucky; });
  $('#unmuteBtn').onclick = unmuteAll;
  initSuggestions(addToFeed);
  new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && currentView() === 'feed') loadFeedBatch();
  }, { rootMargin: `${AHEAD_PX}px` }).observe($('#feedEnd'));
}
