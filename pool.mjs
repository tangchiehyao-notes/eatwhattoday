// 今日吃什麼 — 共用優惠池邏輯（A 抽籤 / B 條件 / C 滑卡 / 店家刊登共用同一池與同一篩選規則）
// 純函式模組：瀏覽器 app.js 與 Node 測試共用。

export function taipeiToday(now = new Date()) {
  // Asia/Taipei 當地日期 YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

const taipeiClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Taipei', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function isActive(deal, today, now = new Date()) {
  if (!deal || !deal.expiresAt) return false; // 到期日必填，缺者不入推薦
  if (Array.isArray(deal.excludedDates) && deal.excludedDates.includes(today)) return false;
  if (deal.startsAt && today < deal.startsAt) return false; // 未開始
  if (deal.startsAt === today && deal.startTime) {
    if (!/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/.test(deal.startTime)) return false;
    if (taipeiClock.format(now) < deal.startTime) return false;
  }
  // Each window belongs to the local calendar day; 24:00 is an exclusive end.
  const windows = deal.mealWindows ?? (deal.mealWindow == null ? null : [deal.mealWindow]);
  if (windows != null) {
    const validTime = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
    const validWindow = (window) => window && typeof window.start === 'string' &&
      typeof window.end === 'string' && validTime.test(window.start) &&
      (validTime.test(window.end) || window.end === '24:00') && window.start < window.end;
    if (!Array.isArray(windows) || !windows.length || !windows.every(validWindow)) return false;
    const clock = taipeiClock.format(now);
    if (!windows.some(({start,end}) => start <= clock && clock < end)) return false;
  }
  if (deal.weekdays?.length) {
    const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
    if (!deal.weekdays.includes(weekday)) return false;
  }
  if (today > deal.expiresAt) return false; // 已過期（到期日當天仍可用，次日排除）
  return true;
}

export function activeDeals(deals, today = taipeiToday(), now = new Date()) {
  return deals.filter((d) => isActive(d, today, now));
}

// Conditional prices remain visible as references outside the recommendation ranking.
export function hasComparablePrice(deal) {
  return (deal.priceKind == null || deal.priceKind === 'perPerson') &&
    Number.isFinite(deal.pricePerPerson) && deal.pricePerPerson >= 0;
}

// 條件篩選：地區 / 預算（每人上限）/ 類型 / 人數
// 預算只比含費每人價；價格需確認（pricePerPerson=null）不混入預算結果，另列 unpriced。
export function cuisinesFor(deal) {
  if (deal.cuisine) return [deal.cuisine];
  return deal.origin === 'merchant' && Array.isArray(deal.types) ? deal.types : [];
}

function citiesFor(deal) {
  return (deal.city || '').split(/[／/、]/u).map((city) => city.trim()).filter(Boolean);
}

export function filterDeals(deals, { city = '全部', budget = null, type = '全部', cuisine = '全部', people = 1, today = taipeiToday(), now = new Date() } = {}) {
  const active = activeDeals(deals, today, now);
  const base = active.filter((d) =>
    (city === '全部' || d.city === city || citiesFor(d).includes(city) || d.city === '全台') &&
    (type === '全部' || (d.types || []).includes(type)) &&
    (cuisine === '全部' || cuisinesFor(d).includes(cuisine)) &&
    people >= (d.minPeople || 1));
  if (budget == null || budget === '' || Number.isNaN(Number(budget))) {
    return { priced: base.filter((d) => hasComparablePrice(d)), unpriced: base.filter((d) => !hasComparablePrice(d)) };
  }
  const cap = Number(budget);
  return {
    priced: base.filter((d) => hasComparablePrice(d) && d.pricePerPerson <= cap),
    unpriced: base.filter((d) => !hasComparablePrice(d)),
  };
}

// 隨機抽最多 n 家不同店／分店（同店不同方案不重複佔位）
export function drawTop(deals, n = 3, rand = Math.random, { explore = false } = {}) {
  const pool = explore ? [...deals] : deals.filter(hasComparablePrice);
  const picked = [];
  const usedShops = new Set();
  while (pool.length && picked.length < n) {
    const i = Math.floor(rand() * pool.length);
    const [d] = pool.splice(i, 1);
    const key = `${d.shop}|${d.branch || ''}`;
    if (usedShops.has(key)) continue;
    usedShops.add(key);
    picked.push(d);
  }
  return picked;
}

// B 條件挑選排序：預算內價格由低到高（同價以到期日近者優先），取前 n
export function rankTop(deals, n = 3) {
  return deals.filter(hasComparablePrice)
    .sort((a, b) => (a.pricePerPerson - b.pricePerPerson) || String(a.expiresAt).localeCompare(String(b.expiresAt)))
    .slice(0, n);
}

export function reasonsFor(deal, { city = '全部', budget = null, type = '全部', people = 1 } = {}) {
  const r = [];
  if (city !== '全部' && citiesFor(deal).includes(city)) r.push(`在${city}`);
  if (budget != null && hasComparablePrice(deal) && deal.pricePerPerson <= Number(budget)) {
    r.push(`每人約 NT$${deal.pricePerPerson}，在預算 NT$${budget} 內`);
  }
  if (type !== '全部' && (deal.types || []).includes(type)) r.push(`符合「${type}」`);
  if ((deal.minPeople || 1) > 1 && people >= deal.minPeople) r.push(`${people} 人符合 ${deal.minPeople} 人起條件`);
  r.push(`優惠到 ${deal.expiresAt}`);
  return r;
}

export function allTypes(deals) {
  const s = new Set();
  for (const d of deals) for (const t of d.types || []) s.add(t);
  return [...s].sort();
}

export function allCuisines(deals) {
  return [...new Set(deals.flatMap(cuisinesFor).filter(Boolean))].sort();
}

export function allCities(deals) {
  return [...new Set(deals.flatMap(citiesFor))].sort();
}
