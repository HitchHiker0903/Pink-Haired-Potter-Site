// Shared code for every public page: header/footer, site text, cart storage.
const PHP = (() => {
  const CART_KEY = 'php_cart_v1';
  const CHECKOUT_KEY = 'php_checkout'; // this browser's open Stripe checkout (if any)

  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (cents) => (Number(cents || 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  // Plain text with blank lines -> <p> paragraphs (safe – no HTML allowed).
  const paras = (text) =>
    String(text || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
      .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

  async function api(path, opts = {}) {
    const res = await fetch(path, { cache: 'no-store', ...opts });
    let data = {};
    try { data = await res.json(); } catch {}
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.data = data;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  let contentPromise;
  const content = () => (contentPromise ||= api('/api/content').catch(() => ({})));

  // ----- Cart (stored in this browser) -----
  const getCart = () => {
    try { return JSON.parse(localStorage.getItem(CART_KEY) || '[]'); } catch { return []; }
  };
  const setCart = (c) => {
    localStorage.setItem(CART_KEY, JSON.stringify(c));
    updateCartCount();
  };
  const getCheckout = () => localStorage.getItem(CHECKOUT_KEY) || '';
  const setCheckout = (id) => (id ? localStorage.setItem(CHECKOUT_KEY, id) : localStorage.removeItem(CHECKOUT_KEY));

  // Adds qty of an item. Returns how many were actually added (0 = already at the max).
  function addToCart(item, qty = 1) {
    const cart = getCart();
    const line = cart.find((l) => l.id === item.id);
    const max = item.available ?? item.max ?? 99;
    const have = line ? line.qty : 0;
    const add = Math.max(0, Math.min(qty, max - have));
    if (!add) return 0;
    if (line) line.qty = have + add;
    else cart.push({ id: item.id, qty: add, title: item.title, price_cents: item.price_cents, image: (item.images && item.images[0]) || item.image || '' });
    setCart(cart);
    return add;
  }
  const cartQty = () => getCart().reduce((n, l) => n + (l.qty || 0), 0);
  function updateCartCount() {
    document.querySelectorAll('.cart-count').forEach((el) => {
      const n = cartQty();
      el.textContent = n;
      el.classList.toggle('hidden', n === 0);
    });
  }

  function toast(html, ms = 3200) {
    let t = document.querySelector('.toast');
    if (!t) {
      t = document.createElement('div');
      t.className = 'toast';
      t.setAttribute('role', 'status');
      document.body.appendChild(t);
    }
    t.innerHTML = html;
    t.classList.add('show');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), ms);
  }
  function addedToast(added, wanted) {
    if (!added) toast('That’s all we have of this piece – it’s already in your cart. <a href="/cart">View cart</a>');
    else if (added < wanted) toast(`Only ${added} more available – added ${added}. <a href="/cart">View cart</a>`);
    else toast(`Added to your cart! <a href="/cart">View cart</a>`);
  }

  // Photo slider with left/right arrows (and swipe on phones).
  function slider(images, alt, { link = '' } = {}) {
    const imgs = images.length ? images : [''];
    const pics = imgs
      .map((u, n) => (u ? `<img src="${esc(u)}" alt="${esc(alt)}${imgs.length > 1 ? ` – photo ${n + 1}` : ''}" class="${n === 0 ? 'on' : ''}" loading="lazy">` : ''))
      .join('');
    const inner = link ? `<a href="${link}" class="slides">${pics}</a>` : `<div class="slides">${pics}</div>`;
    const arrows = imgs.length > 1
      ? `<button type="button" class="arrow prev" aria-label="Previous photo">‹</button><button type="button" class="arrow next" aria-label="Next photo">›</button>
         <div class="dots">${imgs.map((_, n) => `<span class="${n === 0 ? 'on' : ''}"></span>`).join('')}</div>`
      : '';
    return `<div class="slider" data-i="0">${inner}${arrows}</div>`;
  }
  function sliderGo(sl, step) {
    const imgs = sl.querySelectorAll('.slides img');
    const dots = sl.querySelectorAll('.dots span');
    if (imgs.length < 2) return;
    const i = (Number(sl.dataset.i) + step + imgs.length) % imgs.length;
    sl.dataset.i = i;
    imgs.forEach((im, n) => im.classList.toggle('on', n === i));
    dots.forEach((d, n) => d.classList.toggle('on', n === i));
    sl.dispatchEvent(new CustomEvent('slide', { detail: i }));
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('.slider .arrow');
    if (!a) return;
    e.preventDefault();
    sliderGo(a.closest('.slider'), a.classList.contains('next') ? 1 : -1);
  });
  let touchX = null;
  document.addEventListener('touchstart', (e) => { if (e.target.closest('.slider')) touchX = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const sl = e.target.closest('.slider');
    if (!sl || touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 40) sliderGo(sl, dx < 0 ? 1 : -1);
  });

  const qtyPicker = (id, max) =>
    max > 1
      ? `<label class="qty-pick">Qty <select data-qty-for="${esc(id)}">${Array.from({ length: Math.min(max, 20) }, (_, n) => `<option>${n + 1}</option>`).join('')}</select></label>`
      : '';

  const NAV = [['/', 'Home'], ['/shop', 'Shop'], ['/gallery', 'Gallery'], ['/custom', 'Custom Orders'], ['/about', 'About']];

  function renderChrome(c) {
    let here = location.pathname.replace(/\.html$/, '');
    if (here === '/index') here = '/';
    const header = document.getElementById('site-header');
    if (header) {
      header.innerHTML = `
        ${c.announcement ? `<div class="announce">${esc(c.announcement)}</div>` : ''}
        <div class="site-header">
          <div class="wrap header-row">
            <a class="brand" href="/" aria-label="${esc(c.business_name || 'Home')}"><img src="/images/logo-wordmark.png" alt="The Pink Haired Potter"></a>
            <button class="menu-btn" aria-label="Menu" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
            <nav class="nav">
              ${NAV.map(([href, label]) => `<a href="${href}" class="${here === href ? 'active' : ''}">${label}</a>`).join('')}
              <a href="/cart" class="cart-link ${here === '/cart' ? 'active' : ''}" aria-label="Cart">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l-1.2 11.2a2 2 0 0 1-2 1.8H9.2a2 2 0 0 1-2-1.8z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/></svg>
                Cart <span class="cart-count hidden">0</span>
              </a>
            </nav>
          </div>
        </div>`;
      const btn = header.querySelector('.menu-btn');
      const nav = header.querySelector('.nav');
      btn.addEventListener('click', () => {
        nav.classList.toggle('open');
        btn.setAttribute('aria-expanded', nav.classList.contains('open'));
      });
    }
    const footer = document.getElementById('site-footer');
    if (footer) {
      const social = [
        c.instagram_url && `<li><a href="${esc(c.instagram_url)}" target="_blank" rel="noopener">Instagram</a></li>`,
        c.facebook_url && `<li><a href="${esc(c.facebook_url)}" target="_blank" rel="noopener">Facebook</a></li>`,
      ].filter(Boolean).join('');
      footer.innerHTML = `
        <div class="site-footer"><div class="wrap">
          <div class="footer-grid">
            <img src="/images/logo-badge.png" alt="The Pink Haired Potter badge logo">
            <div>
              <h3>Explore</h3>
              <ul>${NAV.map(([h, l]) => `<li><a href="${h}">${l}</a></li>`).join('')}<li><a href="/policies">Shipping, Care &amp; Policies</a></li><li><a href="/admin/" rel="nofollow">Admin</a></li></ul>
            </div>
            <div>
              <h3>Say hello</h3>
              <ul>
                ${c.contact_email ? `<li><a href="mailto:${esc(c.contact_email)}">${esc(c.contact_email)}</a></li>` : ''}
                <li>Handmade in Olathe, Kansas</li>
                ${social}
              </ul>
            </div>
          </div>
          <div class="copyright">© ${new Date().getFullYear()} ${esc(c.business_name || 'The Pink Haired Potter')} · ${esc(c.artist_name || '')}</div>
        </div></div>`;
    }
    updateCartCount();
  }

  // data-text="key" (plain text), data-paras="key" (paragraphs), data-img="key" (photo URL).
  function fillContent(c) {
    document.querySelectorAll('[data-text]').forEach((el) => {
      const v = c[el.dataset.text];
      if (v) el.textContent = v;
    });
    document.querySelectorAll('[data-paras]').forEach((el) => {
      const v = c[el.dataset.paras];
      if (v) el.innerHTML = paras(v);
    });
    document.querySelectorAll('img[data-img]').forEach((el) => {
      const v = c[el.dataset.img];
      const src = v && (v.startsWith('/api/img/') || v.startsWith('/images/')) ? v : el.dataset.fallback;
      if (src && el.getAttribute('src') !== src) el.src = src;
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    renderChrome({});
    const c = await content();
    renderChrome(c);
    fillContent(c);
  });
  window.addEventListener('storage', updateCartCount);
  // Pages restored from the back/forward cache: reload so stock is never stale.
  window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

  return { esc, money, paras, api, content, getCart, setCart, getCheckout, setCheckout, addToCart, addedToast, cartQty, updateCartCount, toast, slider, qtyPicker };
})();
