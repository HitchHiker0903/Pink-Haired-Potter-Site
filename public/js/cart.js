document.addEventListener('DOMContentLoaded', async () => {
  const { api, esc, money, getCart, setCart, getCheckout, setCheckout } = PHP;
  const $ = (id) => document.getElementById(id);
  const linesEl = $('cart-lines');
  const notices = $('cart-notices');
  const zipEl = $('zip');
  const promoEl = $('promo');
  const promoMsg = $('promo-msg');
  const btn = $('checkout-btn');
  const ZIP_KEY = 'php_zip';
  const PROMO_KEY = 'php_promo';
  zipEl.value = localStorage.getItem(ZIP_KEY) || '';
  let promo = localStorage.getItem(PROMO_KEY) || '';
  promoEl.value = promo;
  let quote = null;
  let timer;

  // Came back from Stripe without paying: release the pieces right away.
  if (new URLSearchParams(location.search).get('canceled')) {
    const prev = getCheckout();
    if (prev) {
      try {
        const r = await api('/api/checkout-cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ session_id: prev }) });
        if (r.paid) { location.href = `/success?session_id=${encodeURIComponent(prev)}`; return; }
      } catch {}
      setCheckout('');
    }
    notices.innerHTML = '<div class="notice info canceled">Checkout was canceled – your cart is saved below and the pieces are available again.</div>';
    history.replaceState(null, '', '/cart');
  }

  const method = () => document.querySelector('input[name=method]:checked').value;

  function renderLines(lines) {
    if (!lines.length) {
      linesEl.innerHTML = `<div class="center" style="padding:30px 0"><h2 class="script">Your cart is empty</h2><a class="btn" href="/shop">Go shopping</a></div>`;
      return;
    }
    const eligible = quote?.promo?.limited ? new Set(quote.promo.eligible_ids) : null;
    linesEl.innerHTML = lines.map((l) => `
      <div class="cart-line">
        ${l.image ? `<img src="${esc(l.image)}" alt="">` : '<img alt="">'}
        <div>
          <div class="title">${esc(l.title)}</div>
          <div class="muted">${money(l.price_cents)}</div>
          ${eligible && eligible.has(l.id) ? `<div class="promo-tag">${esc(quote.promo.code)} applies</div>` : ''}
          ${l.max > 1 ? `<label class="hint" style="display:inline;font-weight:400">Qty <input class="qty" type="number" min="1" max="${l.max}" value="${l.qty}" data-qty="${esc(l.id)}"></label>` : ''}
        </div>
        <div style="text-align:right">
          <div style="font-weight:800">${money(l.price_cents * l.qty)}</div>
          <button class="linkbtn" data-remove="${esc(l.id)}">Remove</button>
        </div>
      </div>`).join('');
  }

  async function refresh() {
    const cart = getCart();
    const m = method();
    $('zip-field').classList.toggle('hidden', m !== 'ship');
    const zip = zipEl.value.trim();
    if (!cart.length) {
      quote = null;
      renderLines([]);
      setTotals(null);
      return;
    }
    try {
      quote = await api('/api/shipping-quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: cart.map(({ id, qty }) => ({ id, qty })), zip: /^\d{5}$/.test(zip) ? zip : '', method: m, promo, previous: getCheckout() }),
      });
    } catch (e) {
      notices.innerHTML = `<div class="notice error">${esc(e.message)}</div>`;
      btn.disabled = true;
      return;
    }
    // Keep the saved cart in step with what's actually available.
    const removeIds = new Set(quote.problems.filter((p) => p.remove).map((p) => p.id));
    const byId = new Map(quote.lines.map((l) => [l.id, l]));
    setCart(cart
      .filter((c) => !removeIds.has(c.id))
      .map((c) => (byId.has(c.id) ? { ...c, qty: byId.get(c.id).qty, title: byId.get(c.id).title, price_cents: byId.get(c.id).price_cents, image: byId.get(c.id).image } : c)));
    const keep = notices.querySelector('.notice.info.canceled')?.outerHTML || '';
    notices.innerHTML = keep + quote.problems.map((p) => `<div class="notice info">${esc(p.message)}</div>`).join('');
    if (!quote.pickup_enabled) $('pickup-choice').classList.add('hidden');
    if (quote.pickup_city) $('pickup-hint').textContent = `${quote.pickup_city}. Address shown after checkout.`;

    if (promo && quote.promo) {
      promoMsg.className = 'hint ok';
      promoMsg.textContent = `${quote.promo.code} applied – ${quote.promo.label}${quote.promo.limited ? ' on selected pieces' : ''}.`;
    } else if (promo && quote.promo_error) {
      promoMsg.className = 'hint err';
      promoMsg.textContent = quote.promo_error;
    } else {
      promoMsg.className = 'hint';
      promoMsg.textContent = '';
    }
    renderLines(quote.lines);
    setTotals(quote);
  }

  function setTotals(q) {
    const m = method();
    $('t-sub').textContent = q ? money(q.subtotal_cents) : '–';
    const hasDisc = q && q.discount_cents > 0;
    $('t-disc-row').classList.toggle('hidden', !hasDisc);
    if (hasDisc) {
      $('t-disc-label').textContent = `Discount (${q.promo.code})`;
      $('t-disc').textContent = `−${money(q.discount_cents)}`;
    }
    $('t-ship-label').textContent = m === 'pickup' ? 'Local pickup' : 'Shipping';
    let shipText = '–';
    if (q && q.lines.length) {
      if (m === 'pickup') shipText = 'Free';
      else if (q.need_zip) shipText = 'Enter ZIP';
      else shipText = q.shipping_cents === 0 ? 'Free' : money(q.shipping_cents);
    }
    $('t-ship').textContent = shipText;
    const ready = q && q.lines.length && !q.need_zip;
    $('t-total').textContent = ready ? money(q.total_cents) : '–';
    const blocking = q && q.problems.some((p) => !p.remove && !q.lines.find((l) => l.id === p.id));
    btn.disabled = !ready || blocking || (promo && q && !!q.promo_error);
  }

  function applyPromo() {
    promo = promoEl.value.trim().toUpperCase();
    promoEl.value = promo;
    if (promo) localStorage.setItem(PROMO_KEY, promo);
    else localStorage.removeItem(PROMO_KEY);
    refresh();
  }
  $('promo-btn').addEventListener('click', applyPromo);
  promoEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } });

  linesEl.addEventListener('click', (e) => {
    const id = e.target.closest('[data-remove]')?.dataset.remove;
    if (!id) return;
    setCart(getCart().filter((l) => l.id !== id));
    refresh();
  });
  linesEl.addEventListener('change', (e) => {
    const id = e.target.dataset.qty;
    if (!id) return;
    const qty = Math.max(1, parseInt(e.target.value, 10) || 1);
    setCart(getCart().map((l) => (l.id === id ? { ...l, qty } : l)));
    refresh();
  });
  document.querySelectorAll('input[name=method]').forEach((r) => r.addEventListener('change', refresh));
  zipEl.addEventListener('input', () => {
    zipEl.value = zipEl.value.replace(/\D/g, '').slice(0, 5);
    localStorage.setItem(ZIP_KEY, zipEl.value);
    clearTimeout(timer);
    if (zipEl.value.length === 5 || zipEl.value.length === 0) timer = setTimeout(refresh, 250);
    else if (quote) setTotals({ ...quote, need_zip: true });
  });
  // Stock can change while the cart is open: re-check when the shopper returns to the tab.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Opening secure checkout…';
    try {
      const r = await api('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: getCart().map(({ id, qty }) => ({ id, qty })), zip: zipEl.value.trim(), method: method(), promo, previous: getCheckout() }),
      });
      setCheckout(r.session_id);
      location.href = r.url;
    } catch (e) {
      if (e.data?.paid) {
        location.href = `/success?session_id=${encodeURIComponent(getCheckout())}`;
        return;
      }
      setCheckout('');
      notices.innerHTML = `<div class="notice error">${esc(e.message)}</div>`;
      btn.textContent = 'Checkout securely';
      await refresh();
    }
  });

  refresh();
});
