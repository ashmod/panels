import { fetchRecommendations } from './api.js';
import { comicTitle, faceHtml, state } from './state.js';
import { $, esc, reduceMotion } from './util.js';

const SHOWN = 5;
const POOL = 25;
const LEAVE_MS = 260;

const suggestions = {
  key: null, shown: [], waiting: [], onAdd: null, timer: null,
};

const lineupKey = () => state.selected.join(',');

function rowEl(comic, i) {
  const el = document.createElement('div');
  el.className = 'suggestion';
  el.style.setProperty('--i', i);
  el.innerHTML = `
    ${faceHtml(comic.endpoint)}
    <div class="suggestion-text">
      <span class="suggestion-name">${esc(comic.title)}</span>
      <span class="suggestion-why">Like ${esc(comicTitle(comic.becauseOf))}</span>
    </div>
    <button class="icon-btn" type="button" aria-label="Add ${esc(comic.title)}" title="Add to your comics"><svg class="i"><use href="#i-plus"/></svg></button>`;
  $('button', el).onclick = () => add(comic);
  return el;
}

function paintRows() {
  clearTimeout(suggestions.timer);
  const list = $('#suggestions');
  list.classList.remove('is-leaving', 'is-arriving');
  list.replaceChildren(...suggestions.shown.map(rowEl));
  $('#feedSuggest').hidden = !suggestions.shown.length;
  $('#moreSuggestions').hidden = !suggestions.waiting.length;
}

function add(comic) {
  const at = suggestions.shown.indexOf(comic);
  if (at < 0) return;
  const next = suggestions.waiting.shift();
  suggestions.shown.splice(at, 1, ...(next ? [next] : []));
  if (suggestions.shown.length) suggestions.key = [...state.selected, comic.endpoint].join(',');
  suggestions.onAdd(comic.endpoint);
  paintRows();
  const row = $(`.suggestion:nth-child(${at + 1})`);
  if (!row) return;
  if (next) row.classList.add('is-new');
  $('button', row).focus();
}

function showOthers() {
  suggestions.waiting.push(...suggestions.shown);
  suggestions.shown = suggestions.waiting.splice(0, SHOWN);
  const list = $('#suggestions');
  list.style.flexBasis = `${Math.max(list.scrollHeight, parseFloat(list.style.flexBasis) || 0)}px`;
  if (reduceMotion.matches) {
    paintRows();
    return;
  }
  $('#moreSuggestions svg').animate(
    { rotate: ['0deg', '360deg'] },
    { duration: 600, easing: 'cubic-bezier(0.3, 1.45, 0.5, 1)' },
  );
  list.classList.remove('is-arriving');
  list.classList.add('is-leaving');
  clearTimeout(suggestions.timer);
  suggestions.timer = setTimeout(() => {
    paintRows();
    list.classList.add('is-arriving');
  }, LEAVE_MS);
}

export async function renderSuggestions() {
  const key = lineupKey();
  if (key === suggestions.key) return;
  suggestions.key = key;
  const list = key ? await fetchRecommendations(state.selected, POOL).catch(() => null) : [];
  if (key !== suggestions.key) return;
  if (!list) suggestions.key = null;
  suggestions.waiting = list ?? [];
  suggestions.shown = suggestions.waiting.splice(0, SHOWN);
  paintRows();
}

export function initSuggestions(onAdd) {
  suggestions.onAdd = onAdd;
  $('#moreSuggestions').onclick = showOthers;
}
