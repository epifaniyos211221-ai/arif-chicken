// Arif Chicken (አሪፍ ቺከን) — 60fps Mobile-First PWA Controller
(function () {
  'use strict';

  const STORAGE_KEY = 'arif_chicken_state_v1';
  const I18N = window.ArifI18n;
  const DATA = window.ArifData;
  const STATUSES = ['Pending', 'Preparing', 'Out for Delivery', 'Delivered'];
  const ISSUE_KEYS = ['food', 'delivery', 'billing', 'bug', 'other'];

  // ---------- Safe Helpers ----------
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
    );

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const seed = DATA.getSeedState();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      const parsed = JSON.parse(raw);
      const seed = DATA.getSeedState();
      return {
        lang: I18N.strings[parsed.lang] ? parsed.lang : seed.lang,
        cart: Array.isArray(parsed.cart) ? parsed.cart : [],
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : seed.messages,
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      };
    } catch {
      return DATA.getSeedState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors gracefully
    }
  }

  function t() {
    return I18N.strings[state.lang] || I18N.strings.en;
  }

  function ico(name, cls = '') {
    const body = DATA.icons[name] || DATA.icons.sparkles;
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  function hydrateIcons(root = document) {
    root.querySelectorAll('[data-icon]').forEach((el) => {
      el.innerHTML = ico(el.getAttribute('data-icon'));
    });
  }

  function fmtPrice(num) {
    const cur = t().currency;
    const formatted = Math.round(Number(num) || 0).toLocaleString('en-US');
    return state.lang === 'am' ? `${formatted} ${cur}` : `${formatted} ${cur}`;
  }

  function fmtTime(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function spiceDots(level) {
    const n = level === 'bold' ? 3 : level === 'medium' ? 2 : 1;
    return `<span class="spice-dots" title="${esc(t()[level] || level)}">
      ${[1, 2, 3]
        .map((i) => `<span class="spice-dot ${i <= n ? (level === 'bold' ? 'bold' : 'on') : ''}"></span>`)
        .join('')}
    </span>`;
  }

  function cartCount() {
    return state.cart.reduce((sum, item) => sum + (item.qty || 1), 0);
  }

  function cartSubtotal() {
    return state.cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  }

  function unreadNotifs() {
    return state.notifications.filter((n) => !n.read).length;
  }

  function statusBadgeClass(st) {
    if (st === 'Delivered') return 'badge-sage';
    if (st === 'Out for Delivery') return 'badge-dark';
    if (st === 'Preparing') return 'badge-solid-gold';
    return 'badge-gold';
  }

  function pushNotification(title, body) {
    state.notifications.unshift({
      id: `nt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title,
      body,
      read: false,
      at: new Date().toISOString(),
    });
    state.notifications = state.notifications.slice(0, 20);
    updateHeaderBadges();
  }

  // ---------- App State ----------
  let state = loadState();
  let currentTab = 'home';
  let activeCategory = 'all';
  let activeSpice = 'all';
  let searchQuery = '';
  let ordersSubTab = 'cart'; // 'cart' | 'track' | 'admin'
  let checkoutMode = 'delivery'; // 'delivery' | 'pickup'
  let adminUnlocked = false;
  let selectedIssue = 'food';
  let reportRating = 5;
  let deferredInstallPrompt = null;

  // Preserve form draft values across re-renders
  const checkoutDraft = { name: '', phone: '', address: '', notes: '' };
  const reportDraft = { name: '', phone: '', orderId: '', desc: '' };

  // ---------- DOM Refs ----------
  const views = {
    home: document.getElementById('view-home'),
    menu: document.getElementById('view-menu'),
    orders: document.getElementById('view-orders'),
    support: document.getElementById('view-support'),
    info: document.getElementById('view-info'),
  };
  const elLangPicker = document.getElementById('lang-picker');
  const elLangTrigger = document.getElementById('lang-trigger');
  const elLangMenu = document.getElementById('lang-menu');
  const elLangLabel = document.getElementById('lang-current-label');
  const elCartBadge = document.getElementById('cart-badge');
  const elNotifBadge = document.getElementById('notif-badge');
  const elCartBtn = document.getElementById('btn-header-cart');
  const elNavDot = document.getElementById('nav-orders-dot');
  const elBottomNav = document.getElementById('bottom-nav');
  const elModalRoot = document.getElementById('modal-root');
  const elModalBackdrop = document.getElementById('modal-backdrop');
  const elModalSheet = document.getElementById('modal-sheet');
  const elToastRoot = document.getElementById('toast-root');
  const elFlyLayer = document.getElementById('fly-layer');

  // ---------- Image Skeleton Loader (Zero-Flash Cache Set) ----------
  const loadedImages = new Set();

  function bindImageSkeletons(root) {
    root.querySelectorAll('.img-frame img, .hero-img-wrap img').forEach((img) => {
      const srcKey = img.getAttribute('src') || '';
      const markLoaded = () => {
        if (srcKey) loadedImages.add(srcKey);
        img.classList.add('is-loaded');
        const frame = img.closest('.img-frame');
        if (frame) frame.classList.add('loaded');
      };
      if (loadedImages.has(srcKey) || (img.complete && img.naturalWidth > 0)) {
        markLoaded();
      } else {
        img.addEventListener('load', markLoaded, { once: true });
        img.addEventListener('error', markLoaded, { once: true });
      }
    });
  }

  // ---------- Fly-to-Cart Spring Animation ----------
  function flyToCart(originEl) {
    const cartRect = elCartBtn.getBoundingClientRect();
    const srcRect = originEl ? originEl.getBoundingClientRect() : null;
    const startX = srcRect ? srcRect.left + srcRect.width / 2 - 11 : window.innerWidth / 2 - 11;
    const startY = srcRect ? srcRect.top + srcRect.height / 2 - 11 : window.innerHeight / 2 - 11;
    const endX = cartRect.left + cartRect.width / 2 - 11;
    const endY = cartRect.top + cartRect.height / 2 - 11;

    const dot = document.createElement('div');
    dot.className = 'fly-dot';
    dot.textContent = '+1';
    dot.style.left = `${startX}px`;
    dot.style.top = `${startY}px`;
    elFlyLayer.appendChild(dot);

    const dx = endX - startX;
    const dy = endY - startY;
    const peakY = Math.min(0, dy) - 70;

    if (typeof dot.animate === 'function') {
      const anim = dot.animate(
        [
          { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
          { transform: `translate3d(${dx * 0.45}px, ${peakY}px, 0) scale(1.18)`, opacity: 1, offset: 0.45 },
          { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.35)`, opacity: 0.25 },
        ],
        { duration: 540, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
      );
      anim.onfinish = () => {
        dot.remove();
        bounceCartBadge();
      };
    } else {
      dot.remove();
      bounceCartBadge();
    }
  }

  function bounceCartBadge() {
    elCartBtn.classList.remove('bounce');
    void elCartBtn.offsetWidth;
    elCartBtn.classList.add('bounce');
  }

  // ---------- Toast & Modal ----------
  function showToast(message, actionLabel = '', onAction = null, duration = 3200) {
    const el = document.createElement('div');
    el.className = 'toast';
    const span = document.createElement('span');
    span.textContent = message;
    el.appendChild(span);
    if (actionLabel && typeof onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast-act';
      btn.textContent = actionLabel;
      btn.addEventListener('click', () => {
        onAction();
        el.remove();
      });
      el.appendChild(btn);
    }
    elToastRoot.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(10px)';
      el.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => el.remove(), 200);
    }, duration);
  }

  function openModal(title, html) {
    elModalSheet.innerHTML = `
      <div class="sheet-handle"></div>
      <div class="sheet-head">
        <h2 class="sheet-title">${esc(title)}</h2>
        <button type="button" class="close-btn" id="modal-close" aria-label="Close">${ico('x')}</button>
      </div>
      <div>${html}</div>
    `;
    elModalRoot.classList.remove('hidden');
    document.getElementById('modal-close').addEventListener('click', closeModal);
    bindImageSkeletons(elModalSheet);
  }

  function closeModal() {
    elModalRoot.classList.add('hidden');
    elModalSheet.innerHTML = '';
  }

  // ---------- Header & Nav Sync ----------
  function updateHeaderBadges() {
    const c = cartCount();
    elCartBadge.textContent = String(c);
    elCartBadge.classList.toggle('hidden', c === 0);

    const n = unreadNotifs();
    elNotifBadge.textContent = String(n);
    elNotifBadge.classList.toggle('hidden', n === 0);

    const hasActiveOrders = state.orders.some((o) => o.status !== 'Delivered');
    elNavDot.classList.toggle('hidden', !hasActiveOrders && c === 0);
  }

  function syncLanguageUI() {
    const strings = t();
    document.documentElement.lang = state.lang;
    elLangLabel.textContent = I18N.langLabels[state.lang] || 'English';
    elLangMenu.querySelectorAll('.lang-option').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === state.lang);
    });
    document.querySelectorAll('[data-nav-label]').forEach((el) => {
      const key = el.getAttribute('data-nav-label');
      el.textContent = strings.nav[key] || key;
    });
    updateHeaderBadges();
  }

  function setTab(tab) {
    if (!views[tab]) tab = 'home';
    currentTab = tab;
    Object.entries(views).forEach(([k, el]) => {
      el.classList.remove('no-anim');
      el.classList.toggle('active', k === tab);
    });
    elBottomNav.querySelectorAll('.nav-btn').forEach((btn) => {
      const act = btn.dataset.tab === tab;
      btn.classList.toggle('active', act);
      if (act) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
    renderCurrentTab();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderCurrentTab() {
    if (currentTab === 'home') renderHome();
    else if (currentTab === 'menu') renderMenu();
    else if (currentTab === 'orders') renderOrders();
    else if (currentTab === 'support') renderSupport();
    else if (currentTab === 'info') renderInfo();
  }

  // ---------- Add to Cart Logic ----------
  function quickAddToCart(itemId, originEl) {
    const item = DATA.menu.find((m) => m.id === itemId);
    if (!item) return;
    addItemToCart({
      itemId: item.id,
      title: item.name[state.lang] || item.name.en,
      image: item.image,
      spice: item.spice,
      extras: [],
      unitPrice: item.price,
      qty: 1,
    });
    flyToCart(originEl);
    showToast(`${item.name[state.lang]} — ${t().addedToast}`, t().viewCart, () => {
      ordersSubTab = 'cart';
      setTab('orders');
    });
  }

  function addItemToCart(entry) {
    const sig = `${entry.itemId}|${entry.spice}|${[...entry.extras].sort().join(',')}`;
    const existing = state.cart.find((c) => c.sig === sig);
    if (existing) {
      existing.qty += entry.qty;
    } else {
      state.cart.push({ ...entry, sig });
    }
    saveState();
    updateHeaderBadges();
  }

  // ---------- Vertical-Stack Category Cards ----------
  function renderCategoryCards(attrName) {
    const amLabels = I18N.strings.am.categories;
    const enLabels = I18N.strings.en.categories;
    const omLabels = I18N.strings.om.categories;
    return `
      <div class="cat-card-row" role="tablist" aria-label="${esc(t().categoriesTitle)}">
        ${DATA.categories
          .map((cat) => {
            const thumb = DATA.categoryThumbs && DATA.categoryThumbs[cat];
            const topLbl = state.lang === 'om' ? omLabels[cat] : amLabels[cat];
            const subLbl = enLabels[cat];
            const media = thumb
              ? `<img src="${thumb}" alt="${esc(subLbl)}" width="36" height="36" loading="eager" decoding="async" />`
              : ico('grid');
            return `
              <button type="button" class="cat-card ${activeCategory === cat ? 'active' : ''}" role="tab" aria-selected="${activeCategory === cat}" ${attrName}="${cat}">
                <span class="cat-card-media">${media}</span>
                <span class="cat-card-labels">
                  <span class="cat-card-am">${esc(topLbl)}</span>
                  <span class="cat-card-en">${esc(subLbl)}</span>
                </span>
              </button>
            `;
          })
          .join('')}
      </div>
    `;
  }

  // ---------- VIEW 1: HOME ----------
  function renderHome() {
    const s = t();
    const featured = DATA.menu.filter((m) => m.featured);

    views.home.innerHTML = `
      <div class="search-bar stagger" style="--i:0">
        <span class="search-ico">${ico('search')}</span>
        <input id="home-search" class="search-input" type="search" placeholder="${esc(s.searchPlaceholder)}" value="${esc(searchQuery)}" />
        <button type="button" class="search-filter-btn" id="home-search-go" aria-label="Search Menu">
          ${ico('sliders')}
        </button>
      </div>

      <section class="hero-banner stagger" style="--i:1">
        <div class="hero-img-wrap">
          <img src="./hero-chicken.jpg" alt="Steaming golden crispy Arif Chicken" loading="eager" decoding="async" fetchpriority="high" />
        </div>
        <div class="hero-scrim"></div>
        <div class="hero-content">
          <span class="hero-top-tag">${ico('clock')}<span>${esc(s.deliveryTag)}</span></span>
          <h1 class="hero-title">${esc(s.heroTitle)}</h1>
          <p class="hero-sub">${esc(s.heroSub)}</p>
          <div class="hero-ctas">
            <button type="button" class="btn btn-gold btn-sm" data-action="go-menu-order">${ico('bag')}<span>${esc(s.orderNow)}</span></button>
            <button type="button" class="btn btn-frosted btn-sm" data-action="go-menu">${ico('utensils')}<span>${esc(s.viewMenu)}</span></button>
          </div>
        </div>
      </section>

      <div class="stagger" style="--i:2">
        <div class="section-head" style="margin-bottom:4px;">
          <h2 class="section-title">${esc(s.categoriesTitle)}</h2>
        </div>
        ${renderCategoryCards('data-home-cat')}
      </div>

      <div class="stagger" style="--i:3">
        <div class="section-head" style="margin-bottom:10px;">
          <h2 class="section-title">${esc(s.featuredDeals)}</h2>
          <button type="button" class="section-link" data-action="go-menu">
            <span>${esc(s.seeAll)}</span>${ico('chevronRight')}
          </button>
        </div>
        <div class="carousel-track">
          ${featured
            .map(
              (m, idx) => `
                <article class="deal-card stagger" style="--i:${idx + 2}">
                  <div class="deal-media img-frame" data-action="open-dish" data-id="${m.id}">
                    <img src="${m.image}" alt="${esc(m.name[state.lang])}" loading="lazy" />
                    ${m.badge ? `<span class="media-tag">${esc(s.dealBadge)}</span>` : ''}
                    <span class="rating-tag">${ico('star')}<span>${m.rating.toFixed(1)}</span></span>
                  </div>
                  <div class="deal-body">
                    <h3 class="dish-title">${esc(m.name[state.lang])}</h3>
                    <p class="dish-desc">${esc(m.desc[state.lang])}</p>
                    <div class="deal-foot">
                      <div class="price-wrap">
                        <span class="price-main">${fmtPrice(m.price)}</span>
                        ${m.oldPrice ? `<span class="price-old">${fmtPrice(m.oldPrice)}</span>` : ''}
                      </div>
                      <button type="button" class="add-btn" data-action="quick-add" data-id="${m.id}" aria-label="${esc(s.addToCart)}">
                        ${ico('plus')}
                      </button>
                    </div>
                  </div>
                </article>
              `
            )
            .join('')}
        </div>
      </div>

      <div class="promo-card stagger" style="--i:4">
        <div>
          <div class="promo-eyebrow">${ico('sparkles')}<span>${esc(s.promoEyebrow)}</span></div>
          <h3>${esc(s.promoTitle)}</h3>
          <p>${esc(s.promoSub)}</p>
          <button type="button" class="btn btn-gold btn-sm" style="margin-top:12px;" data-action="go-chat">
            ${ico('chat')}<span>${esc(s.chatNow)}</span>
          </button>
        </div>
        <div class="promo-icon-box">${ico('messageCircle')}</div>
      </div>
    `;

    bindImageSkeletons(views.home);

    const hs = document.getElementById('home-search');
    const goSearch = () => {
      searchQuery = hs.value;
      activeCategory = 'all';
      setTab('menu');
    };
    hs.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') goSearch();
    });
    document.getElementById('home-search-go').addEventListener('click', goSearch);
  }

  // ---------- VIEW 2: MENU (Persistent Shell = Zero Flicker / Zero Scroll Reset) ----------
  let menuShellLang = null;

  function buildMenuListHtml(animate) {
    const s = t();
    const q = searchQuery.trim().toLowerCase();
    const list = DATA.menu.filter((m) => {
      if (activeCategory !== 'all' && m.category !== activeCategory) return false;
      if (activeSpice !== 'all' && m.spice !== activeSpice) return false;
      if (!q) return true;
      const hay = `${m.name.am} ${m.name.en} ${m.name.om} ${m.desc.am} ${m.desc.en} ${m.desc.om}`.toLowerCase();
      return hay.includes(q);
    });

    if (list.length === 0) {
      return `
        <div class="empty-box">
          ${ico('search')}
          <h3>${esc(s.noDishes)}</h3>
          <p>${esc(s.noDishesSub)}</p>
          <button type="button" class="btn btn-gold btn-sm" id="btn-reset-menu-filters">${esc(s.resetFilters)}</button>
        </div>
      `;
    }

    return list
      .map(
        (m, idx) => `
          <article class="menu-card ${animate ? 'stagger' : ''}" ${animate ? `style="--i:${Math.min(idx, 8)}"` : ''}>
            <div class="menu-thumb img-frame" data-action="open-dish" data-id="${m.id}">
              <img src="${m.image}" alt="${esc(m.name[state.lang])}" width="112" height="112" loading="${idx < 5 ? 'eager' : 'lazy'}" decoding="async" />
            </div>
            <div class="menu-info">
              <div data-action="open-dish" data-id="${m.id}" style="cursor:pointer;">
                <div class="menu-top-meta">
                  <span class="badge badge-gold" style="padding:2px 8px;font-size:0.62rem;">${esc(s.categories[m.category])}</span>
                  ${spiceDots(m.spice)}
                </div>
                <h3 class="dish-title" style="margin-top:4px;font-size:0.9rem;">${esc(m.name[state.lang])}</h3>
                <p class="dish-desc" style="margin-top:2px;">${esc(m.desc[state.lang])}</p>
              </div>
              <div class="menu-bottom">
                <div>
                  <span class="price-main" style="font-size:0.92rem;">${fmtPrice(m.price)}</span>
                  <span class="menu-rating" style="margin-left:6px;font-size:0.7rem;">${ico('star')}<span>${m.rating.toFixed(1)}</span></span>
                </div>
                <button type="button" class="add-btn" style="width:32px;height:32px;" data-action="quick-add" data-id="${m.id}" aria-label="${esc(s.addToCart)}">
                  ${ico('plus')}
                </button>
              </div>
            </div>
          </article>
        `
      )
      .join('');
  }

  function syncMenuControls() {
    views.menu.querySelectorAll('[data-menu-cat]').forEach((btn) => {
      const act = btn.dataset.menuCat === activeCategory;
      btn.classList.toggle('active', act);
      btn.setAttribute('aria-selected', String(act));
    });
    views.menu.querySelectorAll('[data-spice-filter]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.spiceFilter === activeSpice);
    });
    const ms = document.getElementById('menu-search');
    if (ms && ms.value !== searchQuery) ms.value = searchQuery;
  }

  function updateMenuListOnly(animate = false) {
    const host = document.getElementById('menu-list-host');
    if (!host) return;
    host.innerHTML = buildMenuListHtml(animate);
    bindImageSkeletons(host);
    const resetBtn = document.getElementById('btn-reset-menu-filters');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        searchQuery = '';
        activeCategory = 'all';
        activeSpice = 'all';
        syncMenuControls();
        updateMenuListOnly(false);
      });
    }
  }

  function renderMenu(forceRebuild = false) {
    const s = t();
    const hostExists = Boolean(document.getElementById('menu-list-host'));
    if (!forceRebuild && hostExists && menuShellLang === state.lang) {
      syncMenuControls();
      updateMenuListOnly(false);
      return;
    }
    menuShellLang = state.lang;

    views.menu.innerHTML = `
      <div>
        <h1 class="section-title" style="font-size:1.3rem;">${esc(s.menuTitle)}</h1>
        <p style="font-size:0.8rem;color:var(--ink-muted);margin-top:2px;">${esc(s.menuSub)}</p>
      </div>

      <div class="search-bar">
        <span class="search-ico">${ico('search')}</span>
        <input id="menu-search" class="search-input" type="search" placeholder="${esc(s.searchPlaceholder)}" value="${esc(searchQuery)}" />
      </div>

      ${renderCategoryCards('data-menu-cat')}

      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
        <span style="font-size:0.72rem;font-weight:700;color:var(--ink-muted);margin-right:4px;">${esc(s.spiceFilter)}:</span>
        ${['all', 'mild', 'medium', 'bold']
          .map(
            (sp) => `
              <button type="button" class="issue-pill ${activeSpice === sp ? 'active' : ''}" style="padding:5px 10px;font-size:0.7rem;" data-spice-filter="${sp}">
                ${esc(sp === 'all' ? s.spiceAll : s[sp])}
              </button>
            `
          )
          .join('')}
      </div>

      <div id="menu-list-host" class="menu-list"></div>
    `;

    bindImageSkeletons(views.menu);
    updateMenuListOnly(true);

    const ms = document.getElementById('menu-search');
    ms.addEventListener('input', (e) => {
      searchQuery = e.target.value;
      updateMenuListOnly(false);
    });
  }

  // ---------- Dish Details Modal ----------
  function openDishModal(itemId) {
    const item = DATA.menu.find((m) => m.id === itemId);
    if (!item) return;
    const s = t();
    let selSpice = item.spice;
    let selExtras = new Set();
    let qty = 1;

    const calcTotal = () => {
      const extrasSum = [...selExtras].reduce((sum, eid) => {
        const ex = DATA.extras.find((e) => e.id === eid);
        return sum + (ex ? ex.price : 0);
      }, 0);
      return (item.price + extrasSum) * qty;
    };

    const draw = () => {
      const unitExtras = [...selExtras].reduce((sum, eid) => {
        const ex = DATA.extras.find((e) => e.id === eid);
        return sum + (ex ? ex.price : 0);
      }, 0);
      openModal(
        item.name[state.lang],
        `
          <div class="dish-hero-modal img-frame">
            <img src="${item.image}" alt="${esc(item.name[state.lang])}" />
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <span class="badge badge-gold">${esc(s.categories[item.category])}</span>
            <span class="menu-rating">${ico('star')}<span>${item.rating.toFixed(1)} (${item.reviews})</span></span>
          </div>
          <p style="font-size:0.84rem;color:var(--ink-secondary);line-height:1.5;margin-bottom:12px;">${esc(item.desc[state.lang])}</p>

          <div style="margin-bottom:14px;">
            <div style="font-size:0.76rem;font-weight:800;margin-bottom:7px;color:var(--ink);">${esc(s.ingredients)}</div>
            <div class="cat-strip">
              ${(item.ingredients[state.lang] || item.ingredients.en)
                .map((ing) => `<span class="badge" style="background:var(--surface-soft);color:var(--ink-secondary);">${esc(ing)}</span>`)
                .join('')}
            </div>
          </div>

          <div style="margin-bottom:14px;">
            <div style="font-size:0.76rem;font-weight:800;margin-bottom:7px;color:var(--ink);">${esc(s.chooseSpice)}</div>
            <div class="option-grid">
              ${['mild', 'medium', 'bold']
                .map(
                  (sp) => `
                    <button type="button" class="option-card ${selSpice === sp ? 'active' : ''}" data-pick-spice="${sp}">
                      ${spiceDots(sp)}
                      <span>${esc(s[sp])}</span>
                    </button>
                  `
                )
                .join('')}
            </div>
          </div>

          <div style="margin-bottom:16px;">
            <div style="font-size:0.76rem;font-weight:800;margin-bottom:7px;color:var(--ink);">${esc(s.extras)}</div>
            <div style="display:flex;flex-direction:column;gap:7px;">
              ${DATA.extras
                .map(
                  (ex) => `
                    <button type="button" class="extra-row ${selExtras.has(ex.id) ? 'active' : ''}" data-toggle-extra="${ex.id}">
                      <span class="extra-left">
                        <span class="extra-check">${selExtras.has(ex.id) ? ico('check') : ''}</span>
                        <span>${esc(s.extrasList[ex.id])}</span>
                      </span>
                      <span class="tabular" style="font-weight:700;font-size:0.8rem;">+${fmtPrice(ex.price)}</span>
                    </button>
                  `
                )
                .join('')}
            </div>
          </div>

          <div style="display:flex;align-items:center;gap:10px;">
            <div class="qty-ctrl" style="padding:5px 6px;">
              <button type="button" class="qty-btn" id="m-qty-minus" aria-label="Decrease">${ico('minus')}</button>
              <span class="qty-val">${qty}</span>
              <button type="button" class="qty-btn" id="m-qty-plus" aria-label="Increase">${ico('plus')}</button>
            </div>
            <button type="button" class="btn btn-gold btn-full" id="m-add-cart">
              ${ico('bag')}<span>${esc(s.addToCart)} · ${fmtPrice(calcTotal())}</span>
            </button>
          </div>
        `
      );

      elModalSheet.querySelectorAll('[data-pick-spice]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selSpice = btn.dataset.pickSpice;
          draw();
        });
      });
      elModalSheet.querySelectorAll('[data-toggle-extra]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const eid = btn.dataset.toggleExtra;
          if (selExtras.has(eid)) selExtras.delete(eid);
          else selExtras.add(eid);
          draw();
        });
      });
      document.getElementById('m-qty-minus').addEventListener('click', () => {
        qty = Math.max(1, qty - 1);
        draw();
      });
      document.getElementById('m-qty-plus').addEventListener('click', () => {
        qty += 1;
        draw();
      });
      document.getElementById('m-add-cart').addEventListener('click', (e) => {
        addItemToCart({
          itemId: item.id,
          title: item.name[state.lang],
          image: item.image,
          spice: selSpice,
          extras: [...selExtras],
          unitPrice: item.price + unitExtras,
          qty,
        });
        flyToCart(e.currentTarget);
        closeModal();
        showToast(`${item.name[state.lang]} ×${qty} — ${s.addedToast}`, s.viewCart, () => {
          ordersSubTab = 'cart';
          setTab('orders');
        });
      });
    };

    draw();
  }

  // ---------- VIEW 3: ORDERS & LIVE ADMIN CHAT ----------
  function renderOrders() {
    const s = t();
    let bodyHtml = '';

    if (ordersSubTab === 'cart') {
      if (state.cart.length === 0) {
        bodyHtml = `
          <div class="empty-box stagger" style="--i:0">
            ${ico('bag')}
            <h3>${esc(s.emptyCart)}</h3>
            <p>${esc(s.emptyCartSub)}</p>
            <button type="button" class="btn btn-gold btn-sm" data-action="go-menu">${ico('utensils')}<span>${esc(s.browseMenu)}</span></button>
          </div>
        `;
      } else {
        const sub = cartSubtotal();
        const fee = checkoutMode === 'delivery' ? DATA.DELIVERY_FEE : 0;
        const tot = sub + fee;

        bodyHtml = `
          <div class="card stagger" style="--i:0">
            ${state.cart
              .map(
                (item, idx) => `
                  <div class="cart-item">
                    <div class="cart-thumb img-frame">
                      <img src="${esc(item.image || './bucket-classic.jpg')}" alt="${esc(item.title)}" width="68" height="68" decoding="async" />
                    </div>
                    <div class="cart-details">
                      <div style="display:flex;justify-content:space-between;gap:6px;">
                        <strong style="font-size:0.88rem;line-height:1.25;">${esc(item.title)}</strong>
                        <button type="button" data-action="remove-cart" data-idx="${idx}" aria-label="${esc(s.remove)}" style="color:var(--ink-dim);">${ico('trash')}</button>
                      </div>
                      <div class="cart-meta">
                        ${esc(s[item.spice] || item.spice)}${
                          item.extras && item.extras.length
                            ? ` · ${item.extras.map((e) => esc(s.extrasList[e] || e)).join(', ')}`
                            : ''
                        }
                      </div>
                      <div class="cart-row-foot">
                        <span class="price-main" style="font-size:0.9rem;">${fmtPrice(item.unitPrice * item.qty)}</span>
                        <div class="qty-ctrl">
                          <button type="button" class="qty-btn" data-action="cart-qty" data-idx="${idx}" data-delta="-1" aria-label="Minus">${ico('minus')}</button>
                          <span class="qty-val">${item.qty}</span>
                          <button type="button" class="qty-btn" data-action="cart-qty" data-idx="${idx}" data-delta="1" aria-label="Plus">${ico('plus')}</button>
                        </div>
                      </div>
                    </div>
                  </div>
                `
              )
              .join('')}
          </div>

          <div class="card stagger" style="--i:1">
            <h2 class="section-title" style="font-size:0.98rem;margin-bottom:10px;">${esc(s.checkoutTitle)}</h2>
            <div class="seg-bar two" style="margin-bottom:12px;">
              <button type="button" class="seg-btn ${checkoutMode === 'delivery' ? 'active' : ''}" data-checkout-mode="delivery">${esc(s.delivery)}</button>
              <button type="button" class="seg-btn ${checkoutMode === 'pickup' ? 'active' : ''}" data-checkout-mode="pickup">${esc(s.pickup)}</button>
            </div>
            <form id="checkout-form" class="form-stack">
              <div class="field">
                <label for="co-name">${esc(s.custName)}</label>
                <input id="co-name" class="input" type="text" required placeholder="${esc(s.custNamePh)}" value="${esc(checkoutDraft.name)}" />
              </div>
              <div class="field">
                <label for="co-phone">${esc(s.custPhone)}</label>
                <input id="co-phone" class="input" type="tel" required placeholder="${esc(s.custPhonePh)}" value="${esc(checkoutDraft.phone)}" />
              </div>
              <div class="field">
                <label for="co-address">${esc(checkoutMode === 'delivery' ? s.addressLabel : s.tableLabel)}</label>
                <input id="co-address" class="input" type="text" required placeholder="${esc(checkoutMode === 'delivery' ? s.addressPh : s.tablePh)}" value="${esc(checkoutDraft.address)}" />
              </div>
              <div class="field">
                <label for="co-notes">${esc(s.notesLabel)}</label>
                <textarea id="co-notes" class="textarea" placeholder="${esc(s.notesPh)}">${esc(checkoutDraft.notes)}</textarea>
              </div>
              <div style="padding-top:6px;">
                <div class="summary-row"><span>${esc(s.subtotal)}</span><span class="tabular">${fmtPrice(sub)}</span></div>
                <div class="summary-row"><span>${esc(s.deliveryFee)}</span><span class="tabular">${fee === 0 ? esc(s.free) : fmtPrice(fee)}</span></div>
                <div class="summary-row total"><span>${esc(s.total)}</span><span class="tabular">${fmtPrice(tot)}</span></div>
              </div>
              <button type="submit" class="btn btn-gold btn-full">${ico('check')}<span>${esc(s.placeOrder)} · ${fmtPrice(tot)}</span></button>
            </form>
          </div>
        `;
      }
    } else if (ordersSubTab === 'track') {
      const ordersHtml =
        state.orders.length > 0
          ? state.orders
              .map((ord) => {
                const stIdx = Math.max(0, STATUSES.indexOf(ord.status));
                return `
                  <div class="card-dark" style="border-radius:var(--r-lg);padding:16px;">
                    <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                      <div>
                        <div class="tabular" style="font-family:var(--font-display);font-size:1rem;font-weight:800;color:var(--gold);">${esc(ord.id)}</div>
                        <div style="font-size:0.74rem;color:var(--on-dark-muted);margin-top:2px;">${esc(ord.customerName)} · ${esc(fmtTime(ord.createdAt))}</div>
                      </div>
                      <span class="badge ${statusBadgeClass(ord.status)}">${esc(s.status[ord.status] || ord.status)}</span>
                    </div>
                    <div style="font-size:0.78rem;color:var(--on-dark-muted);margin-top:8px;">
                      ${ord.items.map((it) => `${it.qty}× ${esc(it.title)}`).join(', ')}
                    </div>
                    <div style="font-size:0.86rem;font-weight:800;color:var(--on-dark);margin-top:6px;">${fmtPrice(ord.total)} · ${esc(ord.mode === 'pickup' ? s.pickup : s.delivery)}</div>
                    <div class="tracker-steps">
                      ${STATUSES.map(
                        (step, i) => `
                          <div class="tracker-step ${i < stIdx ? 'done' : ''} ${i === stIdx ? 'current' : ''}">
                            <div class="step-bar"><span></span></div>
                            <span class="step-lbl">${esc(s.status[step])}</span>
                          </div>
                        `
                      ).join('')}
                    </div>
                  </div>
                `;
              })
              .join('')
          : `<div class="empty-box">${ico('receipt')}<h3>${esc(s.noOrdersYet)}</h3><p>${esc(s.noOrdersSub)}</p></div>`;

      const chatHtml = `
        <div class="chat-panel">
          <div class="chat-head">
            <div class="chat-head-left">
              <img src="./logo.svg" alt="Arif Chicken" class="chat-avatar" width="36" height="36" decoding="async" />
              <div>
                <div style="font-family:var(--font-display);font-size:0.88rem;font-weight:800;">${esc(s.chatTitle)}</div>
                <div style="font-size:0.68rem;color:var(--on-dark-muted);"><span class="online-dot"></span>${esc(s.chatOnline)}</div>
              </div>
            </div>
            <span class="badge badge-solid-gold">Live</span>
          </div>
          <div class="chat-messages" id="cust-chat-box">
            ${state.messages
              .map(
                (msg) => `
                  <div class="chat-bubble ${msg.sender === 'customer' ? 'customer' : 'admin'}">
                    <span>${esc(msg.text)}</span>
                    <span class="chat-meta">${msg.sender === 'admin' ? 'Arif Admin' : esc(s.nav.orders)} · ${esc(fmtTime(msg.at))}</span>
                  </div>
                `
              )
              .join('')}
          </div>
          <div class="chat-quick-chips">
            ${s.chatQuick
              .map((q) => `<button type="button" class="quick-chip" data-quick-msg="${esc(q)}">${esc(q)}</button>`)
              .join('')}
          </div>
          <form id="cust-chat-form" class="chat-compose">
            <input id="cust-chat-input" type="text" placeholder="${esc(s.chatPh)}" />
            <button type="submit" class="chat-send-btn" aria-label="Send">${ico('send')}</button>
          </form>
        </div>
      `;

      bodyHtml = `
        <div class="section-head"><h2 class="section-title">${esc(s.activeOrders)}</h2></div>
        ${ordersHtml}
        ${chatHtml}
      `;
    } else {
      // Admin Dashboard (access code: 1234)
      if (!adminUnlocked) {
        bodyHtml = `
          <div class="card-dark" style="border-radius:var(--r-xl);padding:26px 20px;text-align:center;">
            <div style="width:54px;height:54px;border-radius:18px;background:rgba(255,193,7,0.16);border:1px solid rgba(255,193,7,0.4);color:var(--gold);display:inline-flex;align-items:center;justify-content:center;margin-bottom:12px;">
              ${ico('lock')}
            </div>
            <h2 style="font-family:var(--font-display);font-size:1.15rem;font-weight:800;">${esc(s.adminUnlockTitle)}</h2>
            <p style="font-size:0.8rem;color:var(--on-dark-muted);margin-top:4px;">${esc(s.adminUnlockSub)}</p>
            <form id="admin-pin-form" style="margin-top:16px;display:flex;flex-direction:column;gap:10px;max-width:240px;margin-inline:auto;">
              <input id="admin-pin-input" class="input input-dark tabular" type="password" inputmode="numeric" maxlength="4" placeholder="••••" style="text-align:center;font-size:1.25rem;letter-spacing:0.35em;" />
              <p id="admin-pin-msg" style="font-size:0.74rem;color:var(--gold);min-height:18px;"></p>
              <button type="submit" class="btn btn-gold btn-full">${esc(s.adminUnlockBtn)}</button>
            </form>
            <p style="font-size:0.7rem;color:var(--on-dark-dim);margin-top:12px;">${esc(s.adminHint)}</p>
          </div>
        `;
      } else {
        const rev = state.orders.reduce((sum, o) => sum + (o.total || 0), 0);
        bodyHtml = `
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span class="badge badge-solid-gold">${ico('shield')}<span>Admin Live</span></span>
            <button type="button" class="btn btn-dark btn-sm" id="btn-admin-lock">${ico('lock')}<span>${esc(s.adminLock)}</span></button>
          </div>

          <div class="admin-stats">
            <div class="admin-stat"><strong>${state.orders.length}</strong><span>${esc(s.adminOrders)}</span></div>
            <div class="admin-stat"><strong>${Math.round(rev).toLocaleString()}</strong><span>${esc(s.adminRevenue)} (${esc(s.currency)})</span></div>
            <div class="admin-stat"><strong>${state.reports.length}</strong><span>${esc(s.adminReports)}</span></div>
          </div>

          <div class="section-head"><h2 class="section-title">${esc(s.adminOrders)}</h2></div>
          ${
            state.orders.length > 0
              ? state.orders
                  .map(
                    (o) => `
                      <div class="card">
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                          <div>
                            <strong class="tabular" style="font-size:0.95rem;">${esc(o.id)}</strong>
                            <div style="font-size:0.76rem;color:var(--ink-muted);">${esc(o.customerName)} · ${esc(o.phone)}</div>
                            <div style="font-size:0.74rem;color:var(--ink-secondary);margin-top:3px;">${esc(o.address)}</div>
                          </div>
                          <span class="badge ${statusBadgeClass(o.status)}">${esc(s.status[o.status])}</span>
                        </div>
                        <div style="font-size:0.76rem;color:var(--ink-muted);margin-top:8px;">
                          ${o.items.map((it) => `${it.qty}× ${esc(it.title)}`).join(', ')} · <strong>${fmtPrice(o.total)}</strong>
                        </div>
                        <div style="margin-top:10px;display:flex;align-items:center;gap:8px;">
                          <select class="select" style="padding:8px 10px;font-size:0.78rem;font-weight:700;" data-admin-status="${esc(o.id)}">
                            ${STATUSES.map((st) => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${esc(s.status[st])}</option>`).join('')}
                          </select>
                        </div>
                      </div>
                    `
                  )
                  .join('')
              : `<div class="empty-box"><p>${esc(s.noOrdersYet)}</p></div>`
          }

          <div class="section-head" style="margin-top:4px;"><h2 class="section-title">${esc(s.adminChatTitle)}</h2></div>
          <div class="chat-panel">
            <div class="chat-messages" id="admin-chat-box" style="max-height:220px;min-height:150px;">
              ${state.messages
                .map(
                  (msg) => `
                    <div class="chat-bubble ${msg.sender === 'admin' ? 'customer' : 'admin'}">
                      <span>${esc(msg.text)}</span>
                      <span class="chat-meta">${msg.sender === 'admin' ? 'You (Admin)' : 'Customer'} · ${esc(fmtTime(msg.at))}</span>
                    </div>
                  `
                )
                .join('')}
            </div>
            <form id="admin-chat-form" class="chat-compose">
              <input id="admin-chat-input" type="text" placeholder="${esc(s.adminReplyPh)}" />
              <button type="submit" class="chat-send-btn" aria-label="${esc(s.adminReplySend)}">${ico('send')}</button>
            </form>
          </div>

          <div class="section-head" style="margin-top:4px;"><h2 class="section-title">${esc(s.adminReportsInbox)}</h2></div>
          ${
            state.reports.length > 0
              ? state.reports
                  .map(
                    (rep) => `
                      <div class="card">
                        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;">
                          <div>
                            <strong style="font-size:0.88rem;">${esc(s.issues[rep.issueKey] || rep.issueKey)}</strong>
                            <div style="font-size:0.74rem;color:var(--ink-muted);">${esc(rep.name)} · ${esc(rep.phone)} ${rep.orderId ? `· ${esc(rep.orderId)}` : ''}</div>
                          </div>
                          <span class="badge ${rep.resolved ? 'badge-sage' : 'badge-gold'}">${esc(rep.resolved ? s.adminResolved : `${rep.rating}★`)}</span>
                        </div>
                        <p style="font-size:0.8rem;color:var(--ink-secondary);margin-top:6px;">${esc(rep.description)}</p>
                        ${
                          rep.resolved
                            ? ''
                            : `<button type="button" class="btn btn-dark btn-sm" style="margin-top:10px;" data-resolve-report="${esc(rep.id)}">${ico('check')}<span>${esc(s.adminMarkResolved)}</span></button>`
                        }
                      </div>
                    `
                  )
                  .join('')
              : `<div class="card"><p style="font-size:0.8rem;color:var(--ink-muted);">${esc(s.adminNoReports)}</p></div>`
          }
        `;
      }
    }

    views.orders.innerHTML = `
      <div>
        <h1 class="section-title" style="font-size:1.3rem;">${esc(s.ordersTitle)}</h1>
        <p style="font-size:0.8rem;color:var(--ink-muted);margin-top:2px;">${esc(s.ordersSub)}</p>
      </div>
      <div class="seg-bar">
        <button type="button" class="seg-btn ${ordersSubTab === 'cart' ? 'active' : ''}" data-orders-sub="cart">${ico('bag')}<span>${esc(s.tabCart)}${cartCount() ? ` (${cartCount()})` : ''}</span></button>
        <button type="button" class="seg-btn ${ordersSubTab === 'track' ? 'active' : ''}" data-orders-sub="track">${ico('chat')}<span>${esc(s.tabTrackChat)}</span></button>
        <button type="button" class="seg-btn ${ordersSubTab === 'admin' ? 'active' : ''}" data-orders-sub="admin">${ico('lock')}<span>${esc(s.tabAdmin)}</span></button>
      </div>
      ${bodyHtml}
    `;

    bindImageSkeletons(views.orders);

    // Checkout form bindings
    const coForm = document.getElementById('checkout-form');
    if (coForm) {
      ['name', 'phone', 'address', 'notes'].forEach((field) => {
        const el = document.getElementById(`co-${field}`);
        if (el) el.addEventListener('input', () => { checkoutDraft[field] = el.value; });
      });
      coForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = document.getElementById('co-name').value.trim();
        const phone = document.getElementById('co-phone').value.trim();
        const address = document.getElementById('co-address').value.trim();
        const notes = document.getElementById('co-notes').value.trim();
        if (!name || !phone || !address) {
          showToast(s.fillRequired);
          return;
        }
        const sub = cartSubtotal();
        const fee = checkoutMode === 'delivery' ? DATA.DELIVERY_FEE : 0;
        const orderId = `ARF-${Math.floor(1000 + Math.random() * 9000)}`;
        const newOrder = {
          id: orderId,
          mode: checkoutMode,
          customerName: name,
          phone,
          address,
          notes,
          status: 'Pending',
          items: state.cart.map((c) => ({ ...c })),
          subtotal: sub,
          deliveryFee: fee,
          total: sub + fee,
          createdAt: new Date().toISOString(),
        };
        state.orders.unshift(newOrder);
        state.cart = [];
        checkoutDraft.notes = '';
        state.messages.push({
          id: `m-${Date.now()}`,
          sender: 'admin',
          text: `✅ ${orderId} confirmed for ${name} (${fmtPrice(newOrder.total)}). We'll start frying fresh right away!`,
          at: new Date().toISOString(),
        });
        pushNotification(`${orderId} · ${s.status.Pending}`, `${name} — ${fmtPrice(newOrder.total)}`);
        saveState();
        updateHeaderBadges();
        showToast(`${s.orderSuccess} ${orderId}`);
        ordersSubTab = 'track';
        renderOrders();
      });
    }

    // Customer chat bindings
    const custChatForm = document.getElementById('cust-chat-form');
    const custChatBox = document.getElementById('cust-chat-box');
    if (custChatBox) custChatBox.scrollTop = custChatBox.scrollHeight;
    if (custChatForm) {
      custChatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = document.getElementById('cust-chat-input');
        const txt = inp.value.trim();
        if (!txt) return;
        state.messages.push({
          id: `m-${Date.now()}`,
          sender: 'customer',
          text: txt,
          at: new Date().toISOString(),
        });
        saveState();
        views.orders.classList.add('no-anim');
        renderOrders();
      });
    }

    // Admin PIN gate
    const pinForm = document.getElementById('admin-pin-form');
    if (pinForm) {
      pinForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = document.getElementById('admin-pin-input');
        const msg = document.getElementById('admin-pin-msg');
        if (inp.value.trim() === DATA.ADMIN_PIN) {
          adminUnlocked = true;
          renderOrders();
        } else {
          msg.textContent = s.adminWrongPin;
          inp.classList.remove('pin-shake');
          void inp.offsetWidth;
          inp.classList.add('pin-shake');
          inp.value = '';
          inp.focus();
        }
      });
    }

    const adminLockBtn = document.getElementById('btn-admin-lock');
    if (adminLockBtn) {
      adminLockBtn.addEventListener('click', () => {
        adminUnlocked = false;
        renderOrders();
      });
    }

    const adminChatBox = document.getElementById('admin-chat-box');
    if (adminChatBox) adminChatBox.scrollTop = adminChatBox.scrollHeight;
    const adminChatForm = document.getElementById('admin-chat-form');
    if (adminChatForm) {
      adminChatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const inp = document.getElementById('admin-chat-input');
        const txt = inp.value.trim();
        if (!txt) return;
        state.messages.push({
          id: `m-${Date.now()}`,
          sender: 'admin',
          text: txt,
          at: new Date().toISOString(),
        });
        pushNotification('Arif Chicken Admin', txt);
        saveState();
        views.orders.classList.add('no-anim');
        renderOrders();
      });
    }
  }

  // ---------- VIEW 4: REPORT & SUPPORT ----------
  function renderSupport() {
    const s = t();
    views.support.innerHTML = `
      <div>
        <h1 class="section-title" style="font-size:1.3rem;">${esc(s.supportTitle)}</h1>
        <p style="font-size:0.8rem;color:var(--ink-muted);margin-top:2px;">${esc(s.supportSub)}</p>
      </div>

      <div class="contact-grid stagger" style="--i:0">
        <a class="contact-tile" href="tel:${DATA.SUPPORT_PHONE}">
          ${ico('phone')}<span>${esc(s.callUs)}</span>
        </a>
        <a class="contact-tile" href="${DATA.SUPPORT_WHATSAPP}" target="_blank" rel="noopener noreferrer">
          ${ico('messageCircle')}<span>${esc(s.whatsapp)}</span>
        </a>
        <a class="contact-tile" href="${DATA.SUPPORT_TELEGRAM}" target="_blank" rel="noopener noreferrer">
          ${ico('send')}<span>${esc(s.telegram)}</span>
        </a>
      </div>

      <div class="card stagger" style="--i:1">
        <form id="report-form" class="form-stack">
          <div class="field">
            <label>${esc(s.problemType)}</label>
            <div class="issue-grid">
              ${ISSUE_KEYS.map(
                (k) => `
                  <button type="button" class="issue-pill ${selectedIssue === k ? 'active' : ''}" data-pick-issue="${k}">
                    ${esc(s.issues[k])}
                  </button>
                `
              ).join('')}
            </div>
          </div>

          <div class="field">
            <label for="rp-name">${esc(s.custName)}</label>
            <input id="rp-name" class="input" type="text" required placeholder="${esc(s.custNamePh)}" value="${esc(reportDraft.name)}" />
          </div>
          <div class="field">
            <label for="rp-phone">${esc(s.custPhone)}</label>
            <input id="rp-phone" class="input" type="tel" required placeholder="${esc(s.custPhonePh)}" value="${esc(reportDraft.phone)}" />
          </div>
          <div class="field">
            <label for="rp-order">${esc(s.orderIdLabel)}</label>
            <input id="rp-order" class="input tabular" type="text" placeholder="${esc(s.orderIdPh)}" value="${esc(reportDraft.orderId)}" />
            ${
              state.orders.length > 0
                ? `<div class="cat-strip" style="margin-top:4px;">
                    ${state.orders
                      .slice(0, 3)
                      .map((o) => `<button type="button" class="quick-chip" data-fill-order="${esc(o.id)}">${esc(o.id)}</button>`)
                      .join('')}
                  </div>`
                : ''
            }
          </div>
          <div class="field">
            <label for="rp-desc">${esc(s.descLabel)}</label>
            <textarea id="rp-desc" class="textarea" required placeholder="${esc(s.descPh)}">${esc(reportDraft.desc)}</textarea>
          </div>
          <div class="field">
            <label>${esc(s.ratingLabel)}</label>
            <div class="star-row">
              ${[1, 2, 3, 4, 5]
                .map(
                  (n) => `
                    <button type="button" class="star-btn ${n <= reportRating ? 'on' : ''}" data-pick-star="${n}" aria-label="${n} stars">
                      ${ico('star')}
                    </button>
                  `
                )
                .join('')}
            </div>
          </div>
          <button type="submit" class="btn btn-gold btn-full">${ico('send')}<span>${esc(s.submitReport)}</span></button>
        </form>
      </div>
    `;

    ['name', 'phone', 'orderId', 'desc'].forEach((k) => {
      const id = k === 'orderId' ? 'rp-order' : `rp-${k}`;
      const el = document.getElementById(id);
      if (el) el.addEventListener('input', () => { reportDraft[k] = el.value; });
    });

    document.getElementById('report-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('rp-name').value.trim();
      const phone = document.getElementById('rp-phone').value.trim();
      const orderId = document.getElementById('rp-order').value.trim();
      const desc = document.getElementById('rp-desc').value.trim();
      if (!name || !phone || !desc) {
        showToast(s.reportFill);
        return;
      }
      const refId = `RPT-${Math.floor(100 + Math.random() * 900)}`;
      state.reports.unshift({
        id: refId,
        issueKey: selectedIssue,
        name,
        phone,
        orderId,
        description: desc,
        rating: reportRating,
        resolved: false,
        at: new Date().toISOString(),
      });
      pushNotification(`${refId} · ${s.issues[selectedIssue]}`, s.reportSent);
      reportDraft.desc = '';
      reportDraft.orderId = '';
      saveState();
      showToast(`${s.reportSent} (${refId})`);
      renderSupport();
    });
  }

  // ---------- VIEW 5: APP INFO ----------
  function renderInfo() {
    const s = t();
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

    views.info.innerHTML = `
      <div>
        <h1 class="section-title" style="font-size:1.3rem;">${esc(s.infoTitle)}</h1>
        <p style="font-size:0.8rem;color:var(--ink-muted);margin-top:2px;">${esc(s.infoSub)}</p>
      </div>

      <div class="card-dark stagger" style="--i:0;border-radius:var(--r-xl);padding:20px;">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px;">
          <img src="./logo.svg" alt="Arif Chicken" width="50" height="50" decoding="async" style="width:50px;height:50px;border-radius:15px;object-fit:cover;border:1.5px solid rgba(255,193,7,0.45);" />
          <div>
            <div style="font-family:var(--font-display);font-size:1.12rem;font-weight:800;color:var(--gold);">አሪፍ ቺከን · ARIF CHICKEN</div>
            <div style="font-size:0.75rem;color:var(--on-dark-muted);">${esc(s.companyText)}</div>
          </div>
        </div>
        <h2 style="font-family:var(--font-display);font-size:0.94rem;font-weight:800;color:var(--gold);margin-bottom:4px;">${esc(s.storyTitle)}</h2>
        <p style="font-size:0.82rem;color:var(--on-dark-muted);line-height:1.55;">${esc(s.storyText)}</p>
        <h2 style="font-family:var(--font-display);font-size:0.94rem;font-weight:800;color:var(--gold);margin:14px 0 4px;">${esc(s.freshnessTitle)}</h2>
        <p style="font-size:0.82rem;color:var(--on-dark-muted);line-height:1.55;">${esc(s.freshnessText)}</p>
      </div>

      <div class="card card-cream stagger" style="--i:1">
        <div class="section-head">
          <h2 class="section-title" style="font-size:0.96rem;">${esc(s.installTitle)}</h2>
          <span class="badge badge-gold">PWA</span>
        </div>
        ${
          deferredInstallPrompt && !standalone
            ? `<button type="button" class="btn btn-gold btn-full" id="btn-pwa-install" style="margin-top:12px;">${ico('download')}<span>${esc(s.installBtn)}</span></button>`
            : `<ul class="step-list">
                ${s.installSteps
                  .map((st, idx) => `<li><span class="step-num">${idx + 1}</span><span>${esc(st)}</span></li>`)
                  .join('')}
              </ul>`
        }
      </div>

      <div class="card stagger" style="--i:2">
        <h2 class="section-title" style="font-size:0.96rem;margin-bottom:8px;">${esc(s.appMetaTitle)}</h2>
        <div class="info-row"><span>${esc(s.versionLabel)}</span><span class="badge badge-dark tabular">${DATA.APP_VERSION}</span></div>
        <div class="info-row"><span>${esc(s.offlineLabel)}</span><span class="badge badge-sage">${esc(s.offlineReady)}</span></div>
      </div>

      <div class="card stagger" style="--i:3">
        <h2 class="section-title" style="font-size:0.96rem;margin-bottom:6px;">${esc(s.privacyTitle)}</h2>
        <p style="font-size:0.82rem;color:var(--ink-secondary);line-height:1.55;">${esc(s.privacyText)}</p>
        <button type="button" class="btn btn-dark btn-full" id="btn-reset-demo" style="margin-top:14px;">
          ${ico('refresh')}<span>${esc(s.resetBtn)}</span>
        </button>
      </div>
    `;

    const instBtn = document.getElementById('btn-pwa-install');
    if (instBtn) {
      instBtn.addEventListener('click', async () => {
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        renderInfo();
      });
    }

    document.getElementById('btn-reset-demo').addEventListener('click', () => {
      openModal(
        s.resetConfirmTitle,
        `
          <p style="font-size:0.88rem;color:var(--ink-secondary);line-height:1.55;margin-bottom:16px;">${esc(s.resetConfirmDesc)}</p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
            <button type="button" class="btn btn-cream" id="rst-cancel">${esc(s.cancel)}</button>
            <button type="button" class="btn btn-gold" id="rst-confirm">${esc(s.confirm)}</button>
          </div>
        `
      );
      document.getElementById('rst-cancel').addEventListener('click', closeModal);
      document.getElementById('rst-confirm').addEventListener('click', () => {
        const keepLang = state.lang;
        state = DATA.getSeedState();
        state.lang = keepLang;
        adminUnlocked = false;
        saveState();
        updateHeaderBadges();
        closeModal();
        showToast(s.resetDone);
        renderCurrentTab();
      });
    });
  }

  // ---------- Notifications Sheet ----------
  function openNotificationsModal() {
    const s = t();
    const listHtml =
      state.notifications.length > 0
        ? state.notifications
            .map(
              (n) => `
                <div style="padding:12px;border-radius:14px;background:${n.read ? 'var(--bg-cream)' : 'var(--bg-warm)'};border:1px solid ${n.read ? 'var(--line)' : 'rgba(245,158,11,0.35)'};">
                  <div style="display:flex;justify-content:space-between;gap:8px;">
                    <strong style="font-size:0.84rem;">${esc(n.title)}</strong>
                    <span style="font-size:0.68rem;color:var(--ink-muted);white-space:nowrap;">${esc(fmtTime(n.at))}</span>
                  </div>
                  <p style="font-size:0.78rem;color:var(--ink-secondary);margin-top:3px;">${esc(n.body)}</p>
                </div>
              `
            )
            .join('')
        : `<p style="font-size:0.84rem;color:var(--ink-muted);text-align:center;padding:18px 0;">${esc(s.noNotifs)}</p>`;

    openModal(
      s.notifTitle,
      `
        <div style="display:flex;flex-direction:column;gap:9px;">
          ${listHtml}
          ${
            state.notifications.some((n) => !n.read)
              ? `<button type="button" class="btn btn-dark btn-full btn-sm" id="btn-mark-read" style="margin-top:6px;">${ico('check')}<span>${esc(s.markRead)}</span></button>`
              : ''
          }
        </div>
      `
    );
    const markBtn = document.getElementById('btn-mark-read');
    if (markBtn) {
      markBtn.addEventListener('click', () => {
        state.notifications.forEach((n) => { n.read = true; });
        saveState();
        updateHeaderBadges();
        closeModal();
      });
    }
  }

  // ---------- Global Events ----------
  document.getElementById('btn-brand-home').addEventListener('click', () => setTab('home'));
  elCartBtn.addEventListener('click', () => {
    ordersSubTab = 'cart';
    setTab('orders');
  });
  document.getElementById('btn-notifications').addEventListener('click', openNotificationsModal);
  elModalBackdrop.addEventListener('click', closeModal);

  // Language dropdown toggle
  elLangTrigger.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = !elLangMenu.classList.contains('hidden');
    elLangMenu.classList.toggle('hidden', isOpen);
    elLangTrigger.setAttribute('aria-expanded', String(!isOpen));
  });

  elLangMenu.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-lang]');
    if (!opt) return;
    state.lang = opt.dataset.lang;
    saveState();
    elLangMenu.classList.add('hidden');
    elLangTrigger.setAttribute('aria-expanded', 'false');
    menuShellLang = null;
    syncLanguageUI();
    renderCurrentTab();
  });

  document.addEventListener('click', (e) => {
    if (!elLangPicker.contains(e.target)) {
      elLangMenu.classList.add('hidden');
      elLangTrigger.setAttribute('aria-expanded', 'false');
    }
  });

  elBottomNav.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (btn) setTab(btn.dataset.tab);
  });

  // Main delegated clicks
  document.getElementById('app-main').addEventListener('click', (e) => {
    const homeCat = e.target.closest('[data-home-cat]');
    if (homeCat) {
      activeCategory = homeCat.dataset.homeCat;
      setTab('menu');
      return;
    }

    const menuCat = e.target.closest('[data-menu-cat]');
    if (menuCat) {
      activeCategory = menuCat.dataset.menuCat;
      syncMenuControls();
      updateMenuListOnly(false);
      return;
    }

    const spiceBtn = e.target.closest('[data-spice-filter]');
    if (spiceBtn) {
      activeSpice = spiceBtn.dataset.spiceFilter;
      syncMenuControls();
      updateMenuListOnly(false);
      return;
    }

    const ordSub = e.target.closest('[data-orders-sub]');
    if (ordSub) {
      ordersSubTab = ordSub.dataset.ordersSub;
      views.orders.classList.add('no-anim');
      renderOrders();
      return;
    }

    const modeBtn = e.target.closest('[data-checkout-mode]');
    if (modeBtn) {
      checkoutMode = modeBtn.dataset.checkoutMode;
      views.orders.classList.add('no-anim');
      renderOrders();
      return;
    }

    const quickMsg = e.target.closest('[data-quick-msg]');
    if (quickMsg) {
      views.orders.classList.add('no-anim');
      state.messages.push({
        id: `m-${Date.now()}`,
        sender: 'customer',
        text: quickMsg.dataset.quickMsg,
        at: new Date().toISOString(),
      });
      saveState();
      renderOrders();
      return;
    }

    const issueBtn = e.target.closest('[data-pick-issue]');
    if (issueBtn) {
      selectedIssue = issueBtn.dataset.pickIssue;
      views.support.classList.add('no-anim');
      renderSupport();
      return;
    }

    const fillOrd = e.target.closest('[data-fill-order]');
    if (fillOrd) {
      reportDraft.orderId = fillOrd.dataset.fillOrder;
      const inp = document.getElementById('rp-order');
      if (inp) inp.value = reportDraft.orderId;
      return;
    }

    const starBtn = e.target.closest('[data-pick-star]');
    if (starBtn) {
      reportRating = Number(starBtn.dataset.pickStar);
      views.support.classList.add('no-anim');
      renderSupport();
      return;
    }

    const resolveBtn = e.target.closest('[data-resolve-report]');
    if (resolveBtn) {
      const rep = state.reports.find((r) => r.id === resolveBtn.dataset.resolveReport);
      if (rep) {
        rep.resolved = true;
        saveState();
        renderOrders();
      }
      return;
    }

    const actEl = e.target.closest('[data-action]');
    if (!actEl) return;
    const act = actEl.dataset.action;

    if (act === 'go-menu' || act === 'go-menu-order') {
      setTab('menu');
    } else if (act === 'go-chat') {
      ordersSubTab = 'track';
      setTab('orders');
    } else if (act === 'open-dish') {
      openDishModal(actEl.dataset.id);
    } else if (act === 'quick-add') {
      quickAddToCart(actEl.dataset.id, actEl);
    } else if (act === 'cart-qty') {
      views.orders.classList.add('no-anim');
      const idx = Number(actEl.dataset.idx);
      const delta = Number(actEl.dataset.delta);
      const item = state.cart[idx];
      if (!item) return;
      item.qty += delta;
      if (item.qty <= 0) state.cart.splice(idx, 1);
      saveState();
      updateHeaderBadges();
      renderOrders();
    } else if (act === 'remove-cart') {
      views.orders.classList.add('no-anim');
      const idx = Number(actEl.dataset.idx);
      state.cart.splice(idx, 1);
      saveState();
      updateHeaderBadges();
      renderOrders();
    }
  });

  // Admin status dropdown change
  document.getElementById('app-main').addEventListener('change', (e) => {
    const sel = e.target.closest('[data-admin-status]');
    if (!sel) return;
    const ord = state.orders.find((o) => o.id === sel.dataset.adminStatus);
    if (!ord) return;
    ord.status = sel.value;
    pushNotification(`${ord.id} · ${t().status[ord.status]}`, `${ord.customerName}`);
    saveState();
    showToast(`${ord.id} → ${t().status[ord.status]}`);
    views.orders.classList.add('no-anim');
    renderOrders();
  });

  // Real-time sync across tabs via storage event
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      state = loadState();
      syncLanguageUI();
      renderCurrentTab();
    }
  });

  // PWA Install Prompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    if (currentTab === 'info') renderInfo();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    if (currentTab === 'info') renderInfo();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !elModalRoot.classList.contains('hidden')) closeModal();
  });

  // ---------- Boot ----------
  hydrateIcons();
  syncLanguageUI();
  const hashTab = window.location.hash.replace('#', '');
  setTab(views[hashTab] ? hashTab : 'home');

  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
})();
