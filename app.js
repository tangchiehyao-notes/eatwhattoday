// Frontend build 245
import { startPwaUpdates } from './pwa-update.mjs?v=243';
import {
  taipeiToday, activeDeals, filterDeals, drawTop, rankTop, reasonsFor, allCuisines, allCities, hasComparablePrice, cuisinesFor,
} from './pool.mjs';

const LS_KEY = 'jinri-merchant-deals-v1';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

let officialDeals = [];
let dataTimestamp = '';
let pendingData;
let touchX = null;
const swipedIds = new Set();
let merchantDeals = loadMerchant();

function loadMerchant() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '[]'); } catch { return []; }
}
function saveMerchant() {
  localStorage.setItem(LS_KEY, JSON.stringify(merchantDeals));
}
function pool() {
  return [...officialDeals, ...merchantDeals];
}

function dealCard(deal, { rank = null, reasons = null } = {}) {
  const price = hasComparablePrice(deal)
    ? `<div class="price">每人約 NT$${deal.pricePerPerson.toLocaleString()} <small>含服務費參考價</small></div>
       ${deal.priceNote ? `<div class="price-note">${esc(deal.priceNote)}</div>` : ''}`
    : `<div class="price">${deal.priceKind === 'conditional' ? '條件價，依優惠說明' : '價格需確認'}</div>
       ${deal.priceNote ? `<div class="price-note">${esc(deal.priceNote)}</div>` : ''}`;
  const rankBadge = rank != null
    ? `<span class="rank">No.${rank}</span>`
    : (deal.origin === 'merchant' ? '<span class="rank merchant">店家提供</span>' : '');
  const cuisineTags = cuisinesFor(deal).map(cuisine => `<span class="tag">${esc(cuisine)}</span>`).join('');
  const cuisine = cuisineTags ? `<div class="tags">${cuisineTags}</div>` : '';
  const reasonList = reasons && reasons.length
    ? `<ul class="reasons">${reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
  const source = deal.sourceUrl
    ? `<a href="${esc(deal.sourceUrl)}" target="_blank" rel="noopener">官方公告 ↗</a>`
    : '<span>店家自助刊登</span>';
  return `<article class="deal">
    ${rankBadge}
    <h3>${esc(deal.shop)}</h3>
    <div class="where">${esc(deal.city)}${deal.district ? '・' + esc(deal.district) : ''}${deal.branch ? '・' + esc(deal.branch) : ''}</div>
    <div class="title">${esc(deal.title)}</div>
    ${deal.detail ? `<div class="detail">${esc(deal.detail)}</div>` : ''}
    ${deal.conditions ? `<div class="cond">適用條件：${esc(deal.conditions)}</div>` : ''}
    ${cuisine}
    ${price}
    ${reasonList}
    <div class="meta"><span>優惠到 ${esc(deal.expiresAt)}</span>${source}</div>
  </article>`;
}

function fillSelect(el, values, allLabel) {
  el.innerHTML = [allLabel, ...values].map((v) => `<option>${esc(v)}</option>`).join('');
}

function refreshPoolCount() {
  const today = taipeiToday();
  const n = activeDeals(pool(), today).length;
  $('poolCount').textContent = `今日可用優惠 ${n} 筆`;
  $('poolCount').dataset.updatedAt = dataTimestamp;
  $('poolCount').title = dataTimestamp ? '資料更新 ' + new Date(dataTimestamp).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }) : '';
}

// ---------- A 抽籤機 ----------
let drawing = false;
async function onDraw() {
  if (drawing) return;
  const city = $('drawCity').value;
  const budget = $('drawBudget').value === '' ? null : Number($('drawBudget').value);
  const people = Math.max(1, Number($('drawPeople').value) || 1);
  const { priced, unpriced } = filterDeals(pool(), { city, budget, people });
  const explore = budget === null;
  const candidates = explore ? [...priced, ...unpriced] : priced;
  const hint = $('drawHint');
  const results = $('drawResults');
  const slot = $('slot');
  if (!candidates.length) {
    slot.hidden = true;
    results.innerHTML = `<div class="empty">這個條件下目前沒有符合預算的優惠。<br>試著提高預算、換地區，或減少人數看看。${unpriced.length ? `<br>另有 ${unpriced.length} 筆條件價或價格需確認的優惠。<button id="drawExplore" type="button">不限預算抽籤</button>` : ''}</div>`;
    hint.textContent = '';
    $('drawExplore')?.addEventListener('click', () => { $('drawBudget').value = ''; onDraw(); });
    return;
  }
  drawing = true;
  $('drawBtn').disabled = true;
  results.innerHTML = '';
  hint.textContent = '';
  // 拉霸動畫（可略過：點一下直接出結果；尊重減少動態偏好）
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduced) {
    slot.hidden = false;
    const names = candidates.map((d) => d.shop);
    const started = Date.now();
    await new Promise((resolve) => {
      const tick = () => {
        slot.textContent = names[Math.floor(Math.random() * names.length)];
        if (Date.now() - started > 1100) resolve();
        else setTimeout(tick, 70);
      };
      slot.onclick = resolve;
      tick();
    });
    slot.hidden = true;
    slot.onclick = null;
  }
  const picked = drawTop(candidates, 3, Math.random, { explore });
  results.innerHTML = picked.map((d, i) => dealCard(d, { rank: explore ? null : i + 1 })).join('');
  hint.textContent = explore
    ? '不限預算探索。條件與價格請看各卡片。'
    : `符合預算 ${candidates.length} 筆。`;
  drawing = false;
  $('drawBtn').disabled = false;
  applyPendingDeals();
}

// ---------- B 條件挑選 ----------
function onFilter() {
  const city = $('filterCity').value;
  const cuisine = $('filterType').value;
  const budget = Number($('filterBudget').value);
  const people = Math.max(1, Number($('filterPeople').value) || 1);
  $('filterBudgetVal').textContent = `NT$${budget.toLocaleString()}`;
  const { priced, unpriced } = filterDeals(pool(), { city, budget, cuisine, people });
  const top = rankTop(priced, 3);
  $('filterResults').innerHTML = top.length
    ? top.map((d, i) => dealCard(d, { rank: i + 1, reasons: reasonsFor(d, { city, budget, cuisine, people }) })).join('')
    : '<div class="empty">這個條件下目前沒有符合預算的優惠，試著放寬預算或換類型。</div>';
  $('filterUnpriced').innerHTML = unpriced.length
    ? `<h2 class="section-title">條件價或價格需確認（不列入預算排名）</h2><div class="results">${unpriced.map((d) => dealCard(d)).join('')}</div>`
    : '';
}

// ---------- C 滑卡探索 ----------
let swipeQueue = [];
const favoriteIds = new Set();
let favorites = [];

function swipeShopKey(deal) {
  return `${deal.shop}|${deal.branch || ''}`;
}

function updateSwipe({ shuffle = false } = {}) {
  const city = $('swipeCity').value;
  const budget = $('swipeBudget').value === '' ? null : Number($('swipeBudget').value);
  const currentPool = pool();
  const { priced, unpriced } = filterDeals(currentPool, { city, budget });
  const eligible = new Map(priced.map(deal => [deal.id, deal]));
  const existingIds = new Set(currentPool.map(deal => deal.id));
  const selectedShops = new Set();
  favorites = [];
  for (const id of favoriteIds) {
    if (!existingIds.has(id)) favoriteIds.delete(id);
    const latest = eligible.get(id);
    if (!latest || favorites.length === 3 || selectedShops.has(swipeShopKey(latest))) continue;
    favorites.push(latest);
    selectedShops.add(swipeShopKey(latest));
  }

  const available = new Map((budget === null ? [...priced, ...unpriced] : priced)
    .filter(deal => !favoriteIds.has(deal.id) && !swipedIds.has(deal.id))
    .map(deal => [deal.id, deal]));
  if (shuffle) {
    swipeQueue = [...available.values()];
    for (let i = swipeQueue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [swipeQueue[i], swipeQueue[j]] = [swipeQueue[j], swipeQueue[i]];
    }
  } else {
    const order = new Set([...swipeQueue.map(deal => deal.id), ...available.keys()]);
    swipeQueue = [...order].filter(id => available.has(id)).map(id => available.get(id));
  }
  renderSwipe();
}

function resetSwipe() {
  updateSwipe({ shuffle: true });
}

function swipeRestriction(deal) {
  if (!deal) return '';
  if (!hasComparablePrice(deal)) return '此優惠的單人價未確認，無法列入前三。';
  if (favorites.some(saved => swipeShopKey(saved) === swipeShopKey(deal))) return '這家店已有一個方案在前三。';
  if (favorites.length >= 3) return '這組條件的前三名已選滿。';
  return '';
}

function renderSwipe() {
  const cur = swipeQueue[0];
  const restriction = swipeRestriction(cur);
  $('swipeArea').innerHTML = cur ? dealCard(cur)
    : '<div class="empty">這一輪看完了。換個地區或預算，或看看你已收藏的優惠。</div>';
  $('swipeSkip').disabled = !cur;
  $('swipeLike').disabled = !cur || Boolean(restriction);
  const hint = $('swipeHint');
  if (hint) hint.textContent = restriction;
  $('favCount').textContent = `${favorites.length} / 3`;
  const hiddenCount = favoriteIds.size - favorites.length;
  const hiddenHint = hiddenCount ? `<p class="hint">另有 ${hiddenCount} 筆收藏目前無法列入前三，可能已失效、不符合篩選或與其他方案同店。</p>` : '';
  $('favResults').innerHTML = (favorites.length
    ? favorites.map(deal => dealCard(deal)).join('')
    : '<div class="empty">目前沒有符合條件的收藏。</div>') + hiddenHint;
}

function swipeNext(like) {
  const cur = swipeQueue[0];
  if (!cur || (like && swipeRestriction(cur))) return;
  swipedIds.add(cur.id);
  if (like) favoriteIds.add(cur.id);
  updateSwipe();
}

// ---------- 店家自助刊登 ----------
function formDeal() {
  const f = new FormData($('merchantForm'));
  const priceRaw = f.get('pricePerPerson');
  return {
    id: `merchant-${Date.now()}`,
    shop: String(f.get('shop') || '').trim(),
    branch: String(f.get('branch') || '').trim(),
    city: String(f.get('city') || ''),
    district: String(f.get('district') || '').trim(),
    title: String(f.get('title') || '').trim(),
    detail: String(f.get('detail') || '').trim(),
    conditions: String(f.get('conditions') || '').trim(),
    pricePerPerson: priceRaw === '' || priceRaw == null ? null : Number(priceRaw),
    priceNote: priceRaw === '' || priceRaw == null ? '店家未提供價格，需確認' : '店家提供價格，以店家現場為準',
    minPeople: Math.max(1, Number(f.get('minPeople')) || 1),
    cuisine: String(f.get('cuisine') || '').trim(),
    startsAt: null,
    expiresAt: String(f.get('expiresAt') || ''),
    sourceUrl: String(f.get('sourceUrl') || '').trim(),
    sourceName: '店家自助刊登',
    verifiedAt: taipeiToday(),
    origin: 'merchant',
  };
}
function renderMerchant() {
  const d = formDeal();
  $('merchantPreview').innerHTML = (d.shop || d.title)
    ? dealCard({ ...d, shop: d.shop || '（店名）', title: d.title || '（優惠標題）', expiresAt: d.expiresAt || '未填到期日' })
    : '<div class="empty">填寫左邊表單，這裡即時預覽顧客看到的樣子。</div>';
  const today = taipeiToday();
  $('merchantMine').innerHTML = merchantDeals.length
    ? merchantDeals.map((m) => dealCard(m) + (m.expiresAt < today ? '<p class="hint">（已過期，不會出現在推薦中）</p>' : '')).join('')
    : '<div class="empty">還沒刊登過。</div>';
}
function onMerchantSubmit(e) {
  e.preventDefault();
  const d = formDeal();
  const msg = $('merchantMsg');
  if (!d.shop || !d.title || !d.expiresAt) {
    msg.textContent = '店名、優惠標題、到期日必填。';
    return;
  }
  if (d.expiresAt < taipeiToday()) {
    msg.textContent = '到期日不能是過去的日期。';
    return;
  }
  const dup = pool().some((x) => x.shop === d.shop && x.branch === d.branch && x.title === d.title);
  if (dup) {
    msg.textContent = '推薦池已有相同店家與優惠，不重複刊登。';
    return;
  }
  merchantDeals.unshift(d);
  const cuisineSelect = $('filterType');
  const selectedCuisine = cuisineSelect.value;
  fillSelect(cuisineSelect, allCuisines(pool()), '全部');
  cuisineSelect.value = selectedCuisine || '全部';
  onFilter();
  saveMerchant();
  msg.textContent = '刊登成功！已加入推薦池，抽籤、挑選、滑卡都抽得到。';
  e.target.reset();
  refreshPoolCount();
  renderMerchant();
  resetSwipe();
}

function syncView() {
  const active = ['#swipe', '#filter', '#merchant'].includes(location.hash)
    ? location.hash.slice(1)
    : 'draw';
  document.querySelectorAll('.tab').forEach((tab) => {
    const selected = tab.dataset.view === 'view-' + active;
    tab.classList.toggle('active', selected);
    if (selected) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  });
  document.querySelectorAll('.view').forEach((view) => view.classList.toggle('active', view.id === 'view-' + active));
  window.scrollTo({ top: 0 });
}

async function fetchDeals({ manual = false } = {}) {
  const response = await fetch('deals.json', { cache: manual ? 'reload' : 'no-cache' });
  if (!response.ok || (manual && response.headers.get('X-PWA-Cache') === 'stale')) throw new Error('Deals unavailable');
  const data = await response.json();
  if (!Number.isFinite(Date.parse(data.generatedAt)) || !Array.isArray(data.deals) || !data.deals.length ||
       !data.deals.every(row => row && typeof row.id === 'string' && typeof row.shop === 'string' && typeof row.expiresAt === 'string')) {
    throw new Error('Invalid deals');
  }
  return data;
}

async function refreshDeals(options) {
  pendingData = await fetchDeals(options);
  const timestamp = pendingData.generatedAt;
  const changed = timestamp !== dataTimestamp;
  applyPendingDeals();
  return { changed, timestamp, deferred: changed && Boolean(pendingData) };
}

function applyPendingDeals() {
  if (!pendingData || drawing || touchX !== null) return;
  const {deals, generatedAt} = pendingData;
  pendingData = undefined;
  if (dataTimestamp !== generatedAt) {
    officialDeals = deals;
    dataTimestamp = generatedAt;
    const cities = allCities(pool());
    const cuisines = allCuisines(pool());
    for (const [id, choices] of [['drawCity',cities],['filterCity',cities],['swipeCity',cities],['filterType',cuisines]]) {
      const control = $(id);
      const value = control.value;
      fillSelect(control,choices,'全部');
      if (id === 'swipeCity' && value !== '全部' && !choices.includes(value)) {
        control.add(new Option(value, value));
      }
      if (value) control.value = [...control.options].some(option => option.value === value) ? value : '全部';
    }
  }
  refreshPoolCount();
  onFilter();
  updateSwipe();
}

// ---------- 初始化 ----------
async function init() {
  try {
    const data = await fetchDeals();
    officialDeals = data.deals;
    dataTimestamp = data.generatedAt;
  } catch {
    $('poolCount').textContent = '優惠載入失敗，請重新整理';
  }
  const cities = allCities(pool());
  const cuisines = allCuisines(pool());
  fillSelect($('drawCity'), cities, '全部');
  fillSelect($('filterCity'), cities, '全部');
  fillSelect($('swipeCity'), cities, '全部');
  fillSelect($('filterType'), cuisines, '全部');
  refreshPoolCount();
  onFilter();
  resetSwipe();
  renderMerchant();

  $('drawBtn').addEventListener('click', onDraw);
  for (const id of ['filterCity', 'filterType', 'filterBudget', 'filterPeople']) {
    $(id).addEventListener('input', onFilter);
  }
  $('swipeCity').addEventListener('change', resetSwipe);
  $('swipeBudget').addEventListener('change', resetSwipe);
  $('swipeSkip').addEventListener('click', () => swipeNext(false));
  $('swipeLike').addEventListener('click', () => swipeNext(true));
  // 觸控滑動（右滑收藏、左滑跳過）
  $('swipeArea').addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  $('swipeArea').addEventListener('touchend', (e) => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (dx > 60) swipeNext(true);
    else if (dx < -60) swipeNext(false);
    applyPendingDeals();
  }, { passive: true });
  $('swipeArea').addEventListener('touchcancel', () => { touchX = null; applyPendingDeals(); }, { passive: true });
  $('merchantForm').addEventListener('input', renderMerchant);
  $('merchantForm').addEventListener('submit', onMerchantSubmit);

  window.addEventListener('hashchange', syncView);

  startPwaUpdates({ refreshData: refreshDeals });
}

syncView();
init();
