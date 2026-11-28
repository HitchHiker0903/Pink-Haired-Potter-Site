document.addEventListener('DOMContentLoaded', async () => {
  const { api, esc, money, addToCart, addedToast, slider, qtyPicker } = PHP;
  const grid = document.getElementById('items');
  const chips = document.getElementById('cats');
  let items = [];
  let active = 'All';
  const HOLD_TIP = 'Another shopper is checking out with this piece. If they don’t finish, it comes back within 30 minutes.';

  function render() {
    const list = active === 'All' ? items : items.filter((i) => i.category === active);
    if (!list.length) {
      grid.innerHTML = `<div class="empty" style="grid-column:1/-1">
        <h2 class="script">New pieces are on the way!</h2>
        <p class="muted">Everything has found a home for now. Browse the gallery or request a custom piece.</p>
        <div class="btn-row" style="justify-content:center"><a class="btn" href="/custom">Request a custom piece</a><a class="btn alt" href="/gallery">View the gallery</a></div>
      </div>`;
      return;
    }
    grid.innerHTML = list.map((i) => {
      const link = `/item?id=${encodeURIComponent(i.id)}`;
      return `
      <div class="card" data-card="${esc(i.id)}">
        ${i.available <= 0 ? `<span class="badge hold" title="${HOLD_TIP}">In a checkout</span>` : i.available > 1 ? `<span class="badge">${i.available} available</span>` : ''}
        <div class="thumb">${slider(i.images, i.title, { link })}</div>
        <div class="body">
          <a class="title" href="${link}" style="color:inherit;text-decoration:none">${esc(i.title)}</a>
          <div class="price">${money(i.price_cents)}</div>
          <div class="buy-row">
            ${i.available > 0
              ? `${qtyPicker(i.id, i.available)}<button class="btn small" data-add="${esc(i.id)}">Add to cart</button>`
              : `<button class="btn small block" disabled title="${HOLD_TIP}">In a checkout</button>`}
          </div>
        </div>
      </div>`;
    }).join('');
  }

  grid.addEventListener('click', (e) => {
    const id = e.target.closest('[data-add]')?.dataset.add;
    if (!id) return;
    const item = items.find((i) => i.id === id);
    const qty = Number(grid.querySelector(`[data-qty-for="${CSS.escape(id)}"]`)?.value || 1);
    addedToast(addToCart(item, qty), qty);
  });

  try {
    ({ items } = await api('/api/items'));
  } catch {
    grid.innerHTML = '<div class="empty" style="grid-column:1/-1">The shop couldn’t load. Please refresh the page.</div>';
    return;
  }
  const cats = [...new Set(items.map((i) => i.category).filter(Boolean))].sort();
  if (cats.length > 1) {
    chips.innerHTML = ['All', ...cats].map((c) => `<button class="chip ${c === active ? 'active' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join('');
    chips.addEventListener('click', (e) => {
      const c = e.target.closest('[data-cat]')?.dataset.cat;
      if (!c) return;
      active = c;
      chips.querySelectorAll('.chip').forEach((b) => b.classList.toggle('active', b.dataset.cat === c));
      render();
    });
  }
  render();
});
