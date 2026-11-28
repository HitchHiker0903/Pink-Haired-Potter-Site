// Admin page for The Pink Haired Potter.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (c) => (Number(c || 0) / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const usd = (d) => money(Math.round(Number(d || 0) * 100));
  const lb = (n) => `${Number(n || 0).toFixed(2)} lb`;
  const when = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const clock = (ms) => new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

  async function api(path, { method = 'GET', body, form } = {}) {
    const opts = { method, headers: { 'X-Admin-Request': '1' }, credentials: 'same-origin', cache: 'no-store' };
    if (form) opts.body = form;
    else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    let data = {};
    try { data = await res.json(); } catch {}
    if (res.status === 401) $('#who').innerHTML = `<span style="color:#c00">${esc(data.error || 'Not signed in')}</span> – <a href="">reload</a>`;
    if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
    return data;
  }

  function toast(msg, ms = 2600) {
    const t = $('.toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(t._t);
    t._t = setTimeout(() => t.classList.remove('show'), ms);
  }

  // Shrinks phone photos to max 1600px JPEG before upload.
  async function shrink(file, max = 1600) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { throw new Error(`Can't read "${file.name}". Try a JPG or PNG photo.`); }
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86));
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  }
  async function upload(file, folder) {
    const fd = new FormData();
    fd.append('file', await shrink(file));
    fd.append('folder', folder);
    return (await api('/api/admin/upload', { method: 'POST', form: fd })).url;
  }

  // ---------------- Shipping plan display (shared) ----------------
  const dimTxt = (b) => `${b.l}×${b.w}×${b.h}"`;
  function planHtml(q) {
    if (!q || !q.boxes) return '';
    const boxes = q.boxes.map((b, n) => `
      <div class="box-card">
        <h4>Box ${q.boxes.length > 1 ? `${n + 1} of ${q.boxes.length}: ` : ''}${dimTxt(b.box)}${b.box.custom ? ' <span class="pill warn">custom size – no standard box fits</span>' : ''}</h4>
        <table class="mini">
          ${b.items.map((i) => `<tr><td>${esc(i.title)} – ${i.l}×${i.w}×${i.h}" → wrapped ${i.wrapped.map((x) => +x.toFixed(2)).join('×')}"${i.guessed ? ' <span class="pill warn">no size entered</span>' : ''}</td><td>${lb(i.pieceLbs)}</td></tr>`).join('')}
          <tr><td>Bubble wrap</td><td>${lb(b.wrapLbs)}</td></tr>
          <tr><td>Box</td><td>${lb(b.boxLbs)}</td></tr>
          <tr><td>Tape &amp; fill</td><td>${lb(b.extraLbs)}</td></tr>
          <tr><td><strong>Actual weight</strong></td><td>${lb(b.actualLbs)}</td></tr>
          ${b.dimLbs ? `<tr><td>Dimensional weight (box over 1 cu ft)</td><td>${b.dimLbs} lb</td></tr>` : ''}
          <tr><td>Billed as</td><td>${esc(b.rateRow)}${/^\d+$/.test(b.rateRow) ? ' lb' : ''} · Zone ${q.zone}</td></tr>
          <tr><td>USPS price</td><td>${usd(b.base)}</td></tr>
          ${b.surcharges.map((s) => `<tr><td>${esc(s.label)}</td><td>+${usd(s.amt)}</td></tr>`).join('')}
          ${b.notes.map((s) => `<tr><td colspan="2" class="hint">${esc(s)}</td></tr>`).join('')}
          <tr class="tot"><td>Box postage</td><td>${usd(b.cost)}</td></tr>
        </table>
      </div>`).join('');
    const alts = (q.alternatives || []).filter((a) => a.postage > q.postage).slice(0, 4);
    return `<div class="result">
      <div>ZIP ${esc(q.zip)} → <strong>Zone ${q.zone}</strong> · ${q.boxes.length} box${q.boxes.length > 1 ? 'es' : ''} (${esc(q.plan || '')})</div>
      ${boxes}
      <table class="mini" style="max-width:360px">
        <tr><td>Postage</td><td>${usd(q.postage)}</td></tr>
        ${q.handling ? `<tr><td>Handling fee</td><td>${usd(q.handling)}</td></tr>` : ''}
        <tr class="tot"><td>Customer pays</td><td>${usd(q.total)}</td></tr>
      </table>
      ${alts.length ? `<p class="alts">Other ways it could ship: ${alts.map((a) => `${esc(a.name)} – ${a.boxes} box${a.boxes > 1 ? 'es' : ''}, ${usd(a.postage)}`).join(' · ')}</p>` : ''}
    </div>`;
  }
  function zoneSamples(zoneText) {
    const out = {};
    for (const line of String(zoneText || '').split('\n')) {
      const m = line.trim().match(/^(\d{3})(?:-\d{3})?\s+(\d)/);
      if (m && !out[m[2]]) out[m[2]] = `${m[1]}01`;
    }
    return out;
  }

  // ---------------- Tabs ----------------
  const loaders = {};
  const loaded = new Set();
  const ALWAYS_FRESH = new Set(['items', 'orders', 'promos']); // reload every time you open these
  let currentTab = 'items';
  function showTab(name) {
    currentTab = name;
    $$('#tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    $$('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
    if (!loaded.has(name) || ALWAYS_FRESH.has(name)) {
      loaded.add(name);
      loaders[name]?.();
    }
    history.replaceState(null, '', `#${name}`);
  }
  $('#tabs').addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]')?.dataset.tab;
    if (t) showTab(t);
  });
  // Coming back to this browser tab: refresh live data.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && ALWAYS_FRESH.has(currentTab) && !$('#item-modal').classList.contains('open')) loaders[currentTab]?.();
  });

  // ---------------- Shop items ----------------
  let items = [];
  let itemFilter = 'all';
  let editing = null;
  let photos = [];

  const itemState = (i) => (i.status === 'hidden' ? 'hidden' : i.stock <= 0 ? 'sold' : 'available');
  const hasDims = (i) => i.length_in > 0 && i.width_in > 0 && i.height_in > 0;

  async function loadItems() {
    try {
      await api('/api/admin/sync', { method: 'POST' }).catch(() => {});
      ({ items } = await api('/api/admin/items'));
    } catch (e) {
      $('#item-list').innerHTML = `<div class="notice error">${esc(e.message)}</div>`;
      return;
    }
    $('#category-list').innerHTML = [...new Set(items.map((i) => i.category).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('');
    renderItems();
  }
  loaders.items = loadItems;
  $('#items-refresh').addEventListener('click', loadItems);

  function renderItems() {
    const list = items.filter((i) => itemFilter === 'all' || itemState(i) === itemFilter);
    if (!list.length) {
      $('#item-list').innerHTML = `<div class="empty">${items.length ? 'Nothing here.' : 'No items yet – tap <strong>+ New item</strong> to add your first piece.'}</div>`;
      return;
    }
    $('#item-list').innerHTML = list.map((i) => {
      const st = itemState(i);
      return `<div class="row-card" data-id="${esc(i.id)}">
        ${i.images[0] ? `<img src="${esc(i.images[0])}" alt="">` : '<div class="noimg"></div>'}
        <div>
          <div class="t">${esc(i.title)}</div>
          <div class="meta">
            ${st === 'sold' ? '<span class="pill sold">Sold</span>' : st === 'hidden' ? '<span class="pill hidden-p">Hidden</span>' : '<span class="pill">For sale</span>'}
            ${i.hold && st !== 'sold' ? `<span class="pill hold" title="A shopper is on the Stripe payment page. Released if they cancel, or at ${clock(i.hold.until)} at the latest.">${i.hold.qty} in a checkout until ${clock(i.hold.until)}</span>` : ''}
            ${i.featured ? '<span class="pill feat">Featured</span>' : ''}
            ${hasDims(i) ? '' : '<span class="pill warn">Add size for shipping</span>'}
            ${money(i.price_cents)} · ${i.stock} in stock${i.category ? ` · ${esc(i.category)}` : ''}
          </div>
        </div>
        <div class="row-actions">
          ${itemFilter === 'all' ? `<button class="icon-btn" data-move="-1" title="Move up">↑</button><button class="icon-btn" data-move="1" title="Move down">↓</button>` : ''}
          <button class="btn small" data-edit>Edit</button>
        </div>
      </div>`;
    }).join('');
  }

  $('#item-filter').addEventListener('click', (e) => {
    const f = e.target.closest('[data-f]')?.dataset.f;
    if (!f) return;
    itemFilter = f;
    $$('#item-filter .chip').forEach((c) => c.classList.toggle('active', c.dataset.f === f));
    renderItems();
  });

  $('#item-list').addEventListener('click', async (e) => {
    const card = e.target.closest('[data-id]');
    if (!card) return;
    const id = card.dataset.id;
    if (e.target.closest('[data-edit]')) return openItem(items.find((i) => i.id === id));
    const mv = e.target.closest('[data-move]');
    if (mv) {
      const idx = items.findIndex((i) => i.id === id);
      const to = idx + Number(mv.dataset.move);
      if (to < 0 || to >= items.length) return;
      [items[idx], items[to]] = [items[to], items[idx]];
      renderItems();
      try { await api('/api/admin/reorder', { method: 'POST', body: { table: 'items', ids: items.map((i) => i.id) } }); }
      catch (err) { toast(err.message); }
    }
  });

  function renderPhotos() {
    $('#item-photos').innerHTML = photos.map((u, n) => `
      <div class="ph"><img src="${esc(u)}" alt="">
        <div class="ph-actions">
          <button type="button" data-ph-left="${n}" title="Move left">◀</button>
          <button type="button" data-ph-del="${n}" title="Remove">✕</button>
          <button type="button" data-ph-right="${n}" title="Move right">▶</button>
        </div></div>`).join('') || '<span class="hint">No photos yet.</span>';
  }
  $('#item-photos').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const n = Number(b.dataset.phLeft ?? b.dataset.phDel ?? b.dataset.phRight);
    if (b.dataset.phDel !== undefined) photos.splice(n, 1);
    else {
      const to = b.dataset.phLeft !== undefined ? n - 1 : n + 1;
      if (to < 0 || to >= photos.length) return;
      [photos[n], photos[to]] = [photos[to], photos[n]];
    }
    renderPhotos();
  });
  $('#item-files').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    for (const [n, f] of files.entries()) {
      $('#item-upload-status').textContent = `Uploading ${n + 1} of ${files.length}…`;
      try { photos.push(await upload(f, 'items')); renderPhotos(); }
      catch (err) { toast(err.message, 4000); }
    }
    $('#item-upload-status').textContent = '';
  });

  // Live "shipped alone" estimate while editing an item.
  let estTimer;
  let zoneTextCache = null;
  async function itemEstimate() {
    const piece = { title: $('#f-title').value || 'This piece', lbs: $('#f-weight').value, l: $('#f-l').value, w: $('#f-w').value, h: $('#f-h').value, qty: 1 };
    const el = $('#ship-est');
    if (!(piece.lbs > 0 && piece.l > 0 && piece.w > 0 && piece.h > 0)) {
      el.textContent = 'Enter the weight and size to see what it costs to ship by itself.';
      return;
    }
    try {
      if (zoneTextCache === null) zoneTextCache = (await api('/api/admin/content')).private_usps_zones || '';
      const s = zoneSamples(zoneTextCache);
      const zones = ['1', '4', '6', '8'].filter((z) => s[z]);
      const { quotes } = await api('/api/admin/ship-calc', { method: 'POST', body: { pieces: [piece], zips: zones.map((z) => s[z]) } });
      const b = quotes[0].boxes[0];
      el.innerHTML = `Shipped alone: <strong>${dimTxt(b.box)} box, ${lb(b.actualLbs)}</strong>${b.dimLbs ? ` (billed as ${b.dimLbs} lb by size)` : ''} · ${quotes.map((q) => `Zone ${q.zone} <strong>${usd(q.total)}</strong>`).join(' · ')}`;
    } catch (err) {
      el.textContent = err.message;
    }
  }
  ['#f-weight', '#f-l', '#f-w', '#f-h'].forEach((s) => $(s).addEventListener('input', () => { clearTimeout(estTimer); estTimer = setTimeout(itemEstimate, 400); }));

  function openItem(item) {
    editing = item || null;
    photos = item ? [...item.images] : [];
    $('#item-modal-title').textContent = item ? 'Edit item' : 'New item';
    $('#f-title').value = item?.title || '';
    $('#f-price').value = item ? (item.price_cents / 100).toFixed(2) : '';
    $('#f-weight').value = item?.weight_lbs ?? '';
    $('#f-l').value = item?.length_in ?? '';
    $('#f-w').value = item?.width_in ?? '';
    $('#f-h').value = item?.height_in ?? '';
    $('#f-stock').value = item?.stock ?? 1;
    $('#f-hold').textContent = item?.hold ? `${item.hold.qty} currently in a shopper’s checkout (until ${clock(item.hold.until)} at the latest).` : '';
    $('#f-category').value = item?.category || '';
    $('#f-desc').value = item?.description || '';
    $('#f-featured').checked = !!item?.featured;
    $('#f-hidden').checked = item?.status === 'hidden';
    $('#item-msg').innerHTML = item && !hasDims(item)
      ? '<div class="notice info">This piece was added before shipping used sizes. Enter its <strong>unwrapped</strong> weight and size, then save.</div>'
      : '';
    $('#delete-item').classList.toggle('hidden', !item);
    $('#to-gallery').classList.toggle('hidden', !item);
    $('#mark-sold').classList.toggle('hidden', !item || item.stock <= 0);
    renderPhotos();
    itemEstimate();
    $('#item-modal').classList.add('open');
  }
  const closeItem = () => $('#item-modal').classList.remove('open');
  $('#new-item').addEventListener('click', () => openItem(null));
  $('#item-modal').addEventListener('click', (e) => {
    if (e.target.id === 'item-modal' || e.target.closest('[data-close]')) closeItem();
  });

  const formBody = () => ({
    title: $('#f-title').value,
    price: $('#f-price').value,
    weight_lbs: $('#f-weight').value,
    length_in: $('#f-l').value,
    width_in: $('#f-w').value,
    height_in: $('#f-h').value,
    stock: $('#f-stock').value,
    category: $('#f-category').value,
    description: $('#f-desc').value,
    featured: $('#f-featured').checked,
    status: $('#f-hidden').checked ? 'hidden' : 'active',
    images: photos,
  });

  async function saveItem(overrides = {}) {
    const body = { ...formBody(), ...overrides };
    try {
      if (editing) await api(`/api/admin/items/${editing.id}`, { method: 'PUT', body });
      else await api('/api/admin/items', { method: 'POST', body });
      closeItem();
      toast('Saved!');
      loadItems();
    } catch (err) {
      $('#item-msg').innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
    }
  }
  $('#item-form').addEventListener('submit', (e) => { e.preventDefault(); saveItem(); });
  $('#mark-sold').addEventListener('click', () => {
    if (confirm('Mark this piece as sold (for example, sold at a craft fair)? It will disappear from the shop.')) saveItem({ stock: 0 });
  });
  $('#delete-item').addEventListener('click', async () => {
    if (!confirm('Delete this item permanently? (To keep a record, use "Mark sold" or "Hide" instead.)')) return;
    try { await api(`/api/admin/items/${editing.id}`, { method: 'DELETE' }); closeItem(); toast('Deleted'); loadItems(); }
    catch (err) { toast(err.message); }
  });
  $('#to-gallery').addEventListener('click', async () => {
    if (!photos.length) return toast('Add a photo first.');
    const all = photos.length > 1 && confirm('Copy ALL photos to the gallery? (Cancel = just the main photo)');
    try {
      const r = await api('/api/admin/item-to-gallery', { method: 'POST', body: { id: editing.id, all } });
      toast(`Added ${r.added} photo${r.added > 1 ? 's' : ''} to the gallery`);
      loaded.delete('gallery');
    } catch (err) { toast(err.message); }
  });

  // ---------------- Gallery ----------------
  let gallery = [];
  let collections = [];
  function colPicker(current = '') {
    const opts = [...collections];
    if (current && !opts.includes(current)) opts.push(current);
    return `<div class="col-pick">
      <select data-colsel aria-label="Collection">
        <option value="">No collection</option>
        ${opts.map((c) => `<option value="${esc(c)}" ${c === current ? 'selected' : ''}>${esc(c)}</option>`).join('')}
        <option value="__new">+ New collection…</option>
      </select>
      <input type="text" class="hidden" data-colnew placeholder="New collection name" maxlength="60">
    </div>`;
  }
  const colValue = (wrap) => {
    const sel = $('[data-colsel]', wrap);
    return sel.value === '__new' ? $('[data-colnew]', wrap).value.trim() : sel.value;
  };
  document.addEventListener('change', (e) => {
    if (!e.target.matches('[data-colsel]')) return;
    const box = $('[data-colnew]', e.target.parentElement);
    box.classList.toggle('hidden', e.target.value !== '__new');
    if (e.target.value === '__new') box.focus();
  });

  async function loadGallery() {
    try { ({ photos: gallery } = await api('/api/admin/gallery')); }
    catch (e) { $('#gallery-list').innerHTML = `<div class="notice error">${esc(e.message)}</div>`; return; }
    collections = [...new Set(gallery.map((g) => g.collection).filter(Boolean))].sort();
    const keep = $('#g-collection [data-colsel]') ? colValue($('#g-collection')) : '';
    $('#g-collection').innerHTML = colPicker(keep);
    renderGallery();
  }
  loaders.gallery = loadGallery;

  function renderGallery() {
    $('#gallery-list').innerHTML = gallery.length ? gallery.map((g) => `
      <div class="g-card" data-gid="${esc(g.id)}">
        <img src="${esc(g.url)}" alt="" loading="lazy">
        <div class="g-body">
          <input type="text" data-cap value="${esc(g.caption)}" placeholder="Caption">
          ${colPicker(g.collection)}
          <div class="row-actions">
            <span><button class="icon-btn" data-gmove="-1" title="Move earlier">←</button> <button class="icon-btn" data-gmove="1" title="Move later">→</button></span>
            <span><button class="btn small" data-gsave>Save</button> <button class="icon-btn" data-gdel title="Delete">🗑</button></span>
          </div>
        </div>
      </div>`).join('') : '<div class="empty">No photos yet.</div>';
  }

  $('#gallery-list').addEventListener('click', async (e) => {
    const card = e.target.closest('[data-gid]');
    if (!card) return;
    const id = card.dataset.gid;
    try {
      if (e.target.closest('[data-gsave]')) {
        const caption = $('[data-cap]', card).value;
        const collection = colValue(card);
        await api(`/api/admin/gallery/${id}`, { method: 'PUT', body: { caption, collection } });
        const g = gallery.find((x) => x.id === id);
        g.caption = caption;
        g.collection = collection;
        toast('Saved');
        if (collection && !collections.includes(collection)) {
          collections = [...collections, collection].sort();
          const keep = colValue($('#g-collection'));
          $('#g-collection').innerHTML = colPicker(keep);
          renderGallery();
        }
      } else if (e.target.closest('[data-gdel]')) {
        if (!confirm('Remove this photo from the gallery?')) return;
        await api(`/api/admin/gallery/${id}`, { method: 'DELETE' });
        gallery = gallery.filter((x) => x.id !== id);
        renderGallery();
      } else if (e.target.closest('[data-gmove]')) {
        const idx = gallery.findIndex((x) => x.id === id);
        const to = idx + Number(e.target.closest('[data-gmove]').dataset.gmove);
        if (to < 0 || to >= gallery.length) return;
        [gallery[idx], gallery[to]] = [gallery[to], gallery[idx]];
        renderGallery();
        await api('/api/admin/reorder', { method: 'POST', body: { table: 'gallery', ids: gallery.map((x) => x.id) } });
      }
    } catch (err) { toast(err.message); }
  });

  $('#g-upload').addEventListener('click', async () => {
    const files = [...$('#g-files').files];
    if (!files.length) return toast('Choose photos first.');
    const caption = $('#g-caption').value;
    const collection = colValue($('#g-collection'));
    const added = [];
    for (const [n, f] of files.entries()) {
      $('#g-progress').textContent = `Uploading ${n + 1} of ${files.length}…`;
      try { added.push({ url: await upload(f, 'gallery'), caption, collection }); }
      catch (err) { toast(err.message, 4000); }
    }
    if (added.length) {
      try {
        await api('/api/admin/gallery', { method: 'POST', body: { photos: added } });
        toast(`Added ${added.length} photo${added.length > 1 ? 's' : ''}`);
      } catch (err) { toast(err.message); }
    }
    $('#g-progress').textContent = '';
    $('#g-files').value = '';
    $('#g-caption').value = '';
    loadGallery();
  });

  // ---------------- Orders ----------------
  const ORDER_STATUSES = ['new', 'packed', 'shipped', 'picked up', 'canceled'];
  let meInfo = null;

  function webhookBanner(me, sync, orderCount) {
    const w = me?.webhook_status;
    const mode = me?.stripe_mode === 'live' ? 'Live' : 'Test/sandbox';
    let html;
    if (!me?.webhook) {
      html = `<div class="notice error"><strong>Stripe webhook secret is missing.</strong> Orders are still recorded when the customer reaches the thank-you page or when this tab checks Stripe, but add <code>STRIPE_WEBHOOK_SECRET</code> in Cloudflare so every order is recorded instantly. See SETUP-GUIDE.md → “Stripe webhook”.</div>`;
    } else if (!w) {
      html = `<div class="notice info"><strong>No messages from Stripe yet.</strong> If you’ve completed a test purchase and see this, Stripe isn’t reaching the site – check the webhook URL and that it was created in the same Stripe ${esc(mode.toLowerCase())} account as your secret key. Orders are still picked up below by checking Stripe directly.</div>`;
    } else if (!w.ok) {
      html = `<div class="notice error"><strong>Last Stripe webhook failed</strong> (${when(w.at)}): ${esc(w.error)}</div>`;
    } else {
      html = `<div class="notice"><strong>Stripe webhook working.</strong> Last message ${when(w.at)} – ${esc(w.type || '')}${w.note ? ` (${esc(w.note)})` : ''}. Keys: ${esc(mode)}.</div>`;
    }
    if (sync?.recorded) html += `<div class="notice">Found ${sync.recorded} paid order${sync.recorded > 1 ? 's' : ''} by checking Stripe directly – added below.</div>`;
    if (sync?.errors?.length) html += `<div class="notice error">Couldn’t check Stripe: ${esc(sync.errors[0])}</div>`;
    return html;
  }

  async function loadOrders() {
    let orders, sync;
    try {
      [{ orders, sync }, meInfo] = await Promise.all([api('/api/admin/orders'), api('/api/admin/me')]);
    } catch (e) { $('#order-list').innerHTML = `<div class="notice error">${esc(e.message)}</div>`; return; }
    $('#webhook-status').innerHTML = webhookBanner(meInfo, sync, orders.length);
    if (!orders.length) { $('#order-list').innerHTML = '<div class="empty">No orders yet. They appear here automatically after checkout.</div>'; return; }
    $('#order-list').innerHTML = orders.map((o) => {
      const items = JSON.parse(o.items || '[]');
      let addr = '';
      try {
        const a = JSON.parse(o.shipping_address || 'null');
        if (a) addr = [a.name, a.line1, a.line2, `${a.city || ''}, ${a.state || ''} ${a.postal_code || ''}`].filter(Boolean).map(esc).join('<br>');
      } catch {}
      let sp = null;
      try { sp = JSON.parse(o.ship_plan || 'null'); } catch {}
      const plan = sp?.plan;
      return `<details class="detail" data-oid="${esc(o.id)}">
        <summary>
          <span><strong>${esc(o.name || o.email || 'Customer')}</strong> · ${when(o.created_at)}<br>
            <span class="pill ${o.status === 'new' ? 'hold' : ''}">${esc(o.status)}</span>
            <span class="pill ${o.fulfillment === 'pickup' ? 'feat' : ''}">${o.fulfillment === 'pickup' ? 'Pickup' : 'Ship'}</span>
            ${o.promo_code ? `<span class="pill">${esc(o.promo_code)}</span>` : ''}
            ${o.zip_mismatch ? '<span class="pill warn">ZIP differs from estimate</span>' : ''}</span>
          <strong>${money(o.total_cents)}</strong>
        </summary>
        <div class="kv">
          <div>Items</div><div>${items.map((i) => `${esc(i.title || i.id)}${i.qty > 1 ? ` × ${i.qty}` : ''}`).join('<br>')}</div>
          <div>Email</div><div><a href="mailto:${esc(o.email)}">${esc(o.email)}</a></div>
          ${o.phone ? `<div>Phone</div><div>${esc(o.phone)}</div>` : ''}
          ${addr ? `<div>Ship to</div><div>${addr}</div>` : ''}
          <div>Subtotal</div><div>${money(o.subtotal_cents)}</div>
          ${o.discount_cents ? `<div>Discount</div><div>−${money(o.discount_cents)}${o.promo_code ? ` (${esc(o.promo_code)})` : ''}</div>` : ''}
          <div>Shipping charged</div><div>${money(o.shipping_cents)}</div>
          ${o.tax_cents ? `<div>Tax</div><div>${money(o.tax_cents)}</div>` : ''}
        </div>
        ${plan ? `<details><summary class="linkbtn">How to pack it (boxes &amp; postage estimate)</summary>${planHtml(plan)}</details>` : ''}
        ${sp?.actual ? `<div class="notice info" style="margin-top:10px">Shipping was estimated for ZIP ${esc(o.est_zip)} (Zone ${plan?.zone ?? '?'}), but the address is ZIP ${esc(sp.actual.zip)} (Zone ${sp.actual.zone}). Postage for the real address: <strong>${usd(sp.actual.postage)}</strong>.</div>` : ''}
        <div class="form-grid" style="margin-top:12px">
          <div class="field"><label>Status</label><select data-ostatus>${ORDER_STATUSES.map((s) => `<option ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          <div class="field"><label>Notes <span class="hint">(tracking #, etc.)</span></label><input type="text" data-onotes value="${esc(o.notes)}"></div>
        </div>
        <button class="btn small" data-osave>Save</button>
      </details>`;
    }).join('');
  }
  loaders.orders = loadOrders;
  $('#orders-refresh').addEventListener('click', async () => { await loadOrders(); toast('Checked with Stripe'); });
  $('#order-list').addEventListener('click', async (e) => {
    if (!e.target.closest('[data-osave]')) return;
    const d = e.target.closest('[data-oid]');
    try {
      await api(`/api/admin/orders/${d.dataset.oid}`, { method: 'PUT', body: { status: $('[data-ostatus]', d).value, notes: $('[data-onotes]', d).value } });
      toast('Saved');
    } catch (err) { toast(err.message); }
  });

  // ---------------- Custom requests ----------------
  const REQ_STATUSES = ['new', 'quoted', 'deposit paid', 'in progress', 'complete', 'declined'];
  async function loadRequests() {
    let requests;
    try { ({ requests } = await api('/api/admin/requests')); }
    catch (e) { $('#request-list').innerHTML = `<div class="notice error">${esc(e.message)}</div>`; return; }
    if (!requests.length) { $('#request-list').innerHTML = '<div class="empty">No custom requests yet.</div>'; return; }
    $('#request-list').innerHTML = requests.map((r) => {
      const rows = [['Email', `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>`], ['Phone', esc(r.phone)], ['Piece', esc(r.piece_type)], ['How many', esc(r.quantity)], ['Size', esc(r.size)], ['Colors', esc(r.colors)], ['Needed by', esc(r.deadline)], ['Budget', esc(r.budget)], ['Details', esc(r.details).replace(/\n/g, '<br>')]]
        .filter(([, v]) => v).map(([k, v]) => `<div>${k}</div><div>${v}</div>`).join('');
      return `<details class="detail" data-rid="${esc(r.id)}">
        <summary>
          <span><strong>${esc(r.name)}</strong> · ${esc(r.piece_type || 'Custom piece')} · ${when(r.created_at)}<br>
          <span class="pill ${r.status === 'new' ? 'hold' : ''}">${esc(r.status)}</span>${r.deposit_paid ? '<span class="pill">Deposit paid</span>' : ''}</span>
        </summary>
        <div class="kv">${rows}</div>
        ${r.photo_key ? `<a href="/api/admin/img/${esc(r.photo_key)}" target="_blank"><img class="ref-photo" src="/api/admin/img/${esc(r.photo_key)}" alt="Reference photo"></a>` : ''}
        <div class="form-grid">
          <div class="field"><label>Status</label><select data-rstatus>${REQ_STATUSES.map((s) => `<option ${s === r.status ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          <div class="field"><label>Private notes</label><input type="text" data-rnotes value="${esc(r.notes)}"></div>
        </div>
        <div class="btn-row"><button class="btn small" data-rsave>Save</button><button class="btn small alt danger" data-rdel>Delete</button></div>
        <hr style="border:0;border-top:2px dashed var(--line);margin:18px 0">
        <h3>Payment link</h3>
        ${r.deposit_url ? `<p class="hint">${money(r.deposit_amount_cents)} link${r.deposit_paid ? ' – <strong>paid</strong>' : ''}:</p><div class="copy-box"><input type="text" readonly value="${esc(r.deposit_url)}"><button class="btn small alt" data-copy>Copy</button></div>` : ''}
        <div class="form-grid">
          <div class="field"><label>Amount $</label><input type="number" step="0.01" min="0.5" data-damount></div>
          <div class="field"><label>Label</label><input type="text" data-dlabel placeholder="Custom mug set – 50% deposit"></div>
        </div>
        <button class="btn small" data-deposit>Create payment link</button>
        <p class="hint">Creates a one-time Stripe link (it stops working after one payment). Copy it into an email to your customer.</p>
      </details>`;
    }).join('');
  }
  loaders.requests = loadRequests;
  $('#request-list').addEventListener('click', async (e) => {
    const d = e.target.closest('[data-rid]');
    if (!d) return;
    const id = d.dataset.rid;
    try {
      if (e.target.closest('[data-rsave]')) {
        await api(`/api/admin/requests/${id}`, { method: 'PUT', body: { status: $('[data-rstatus]', d).value, notes: $('[data-rnotes]', d).value } });
        toast('Saved');
      } else if (e.target.closest('[data-rdel]')) {
        if (!confirm('Delete this request and its photo?')) return;
        await api(`/api/admin/requests/${id}`, { method: 'DELETE' });
        d.remove();
      } else if (e.target.closest('[data-copy]')) {
        const inp = $('.copy-box input', d);
        await navigator.clipboard.writeText(inp.value).catch(() => { inp.select(); document.execCommand('copy'); });
        toast('Link copied');
      } else if (e.target.closest('[data-deposit]')) {
        const amount = $('[data-damount]', d).value;
        if (!amount) return toast('Enter an amount first.');
        if (!confirm(`Create a one-time payment link for $${Number(amount).toFixed(2)}?`)) return;
        const { url } = await api('/api/admin/deposit-link', { method: 'POST', body: { id, amount, label: $('[data-dlabel]', d).value } });
        await navigator.clipboard.writeText(url).catch(() => {});
        toast('Payment link created and copied!');
        loadRequests();
      }
    } catch (err) { toast(err.message, 4000); }
  });

  // ---------------- Promo codes ----------------
  let promos = [];
  let editingPromo = null;
  const kindLabel = (p) => (p.kind === 'percent' ? `${p.value}% off` : p.kind === 'amount' ? `${usd(p.value)} off` : 'Free shipping');
  const promoIds = (p) => { try { return JSON.parse(p.item_ids || '[]'); } catch { return []; } };
  const appliesSome = () => $('input[name=p-applies]:checked').value === 'some';

  function promoKindUI() {
    const k = $('#p-kind').value;
    $('#p-value-field').classList.toggle('hidden', k === 'free_shipping');
    $('#p-value-label').textContent = k === 'percent' ? 'Percent off *' : 'Dollars off *';
    $('#p-applies-hint').textContent = k === 'free_shipping'
      ? 'Free shipping only when the cart includes at least one of these pieces.'
      : 'The discount only comes off these pieces.';
    $('#p-items').classList.toggle('hidden', !appliesSome());
  }
  $('#p-kind').addEventListener('change', promoKindUI);
  $$('input[name=p-applies]').forEach((r) => r.addEventListener('change', promoKindUI));

  function renderPromoItems(selected = []) {
    const sel = new Set(selected);
    const list = items.filter((i) => i.status !== 'hidden' || sel.has(i.id));
    $('#p-items').innerHTML = list.length ? list.map((i) => `
      <label><input type="checkbox" value="${esc(i.id)}" ${sel.has(i.id) ? 'checked' : ''}>
        ${i.images[0] ? `<img src="${esc(i.images[0])}" alt="">` : '<span class="noimg"></span>'}
        <span>${esc(i.title)}<span class="sub">${money(i.price_cents)}${i.stock <= 0 ? ' · sold' : ''}${i.category ? ` · ${esc(i.category)}` : ''}</span></span></label>`).join('')
      : '<p class="hint">No shop items yet.</p>';
  }

  function promoStatus(p) {
    if (!p.active) return '<span class="pill hidden-p">Paused</span>';
    if (p.expires && Date.now() > Date.parse(`${p.expires}T23:59:59-06:00`)) return '<span class="pill sold">Expired</span>';
    if (p.max_uses > 0 && p.uses >= p.max_uses) return '<span class="pill sold">Used up</span>';
    return '<span class="pill">Active</span>';
  }

  async function loadPromos() {
    try {
      [{ promos }, { items }] = await Promise.all([api('/api/admin/promos'), api('/api/admin/items')]);
    } catch (e) { $('#promo-list').innerHTML = `<div class="notice error">${esc(e.message)}</div>`; return; }
    if (!editingPromo) renderPromoItems([]);
    const titleOf = (id) => items.find((i) => i.id === id)?.title || 'deleted piece';
    $('#promo-list').innerHTML = promos.length ? promos.map((p) => {
      const ids = promoIds(p);
      return `<div class="row-card no-img" data-code="${esc(p.code)}">
        <div>
          <div class="t">${esc(p.code)} <span class="hint">– ${esc(kindLabel(p))}${ids.length ? ` on ${ids.length} piece${ids.length > 1 ? 's' : ''}` : ' on everything'}</span></div>
          <div class="meta">${promoStatus(p)}
            Used ${p.uses}${p.max_uses ? ` of ${p.max_uses}` : ''} time${p.uses === 1 ? '' : 's'}
            ${p.min_subtotal_cents ? ` · min order ${money(p.min_subtotal_cents)}` : ''}
            ${p.expires ? ` · expires ${esc(p.expires)}` : ''}
            ${p.note ? ` · ${esc(p.note)}` : ''}
            ${ids.length ? `<br>Pieces: ${ids.map((id) => esc(titleOf(id))).join(', ')}` : ''}</div>
        </div>
        <div class="row-actions">
          <button class="btn small alt" data-ptoggle>${p.active ? 'Pause' : 'Turn on'}</button>
          <button class="btn small" data-pedit>Edit</button>
          <button class="icon-btn" data-pdel title="Delete">🗑</button>
        </div>
      </div>`;
    }).join('') : '<div class="empty">No promo codes yet.</div>';
    promoKindUI();
  }
  loaders.promos = loadPromos;

  const promoBody = () => ({
    code: $('#p-code').value,
    kind: $('#p-kind').value,
    value: $('#p-value').value,
    min_subtotal: $('#p-min').value,
    expires: $('#p-expires').value,
    max_uses: $('#p-max').value,
    note: $('#p-note').value,
    active: $('#p-active').checked,
    applies: appliesSome() ? 'some' : 'all',
    item_ids: $$('#p-items input:checked').map((c) => c.value),
  });
  const promoBodyFrom = (p, overrides = {}) => {
    const ids = promoIds(p);
    return { kind: p.kind, value: p.value, min_subtotal: p.min_subtotal_cents / 100, expires: p.expires, max_uses: p.max_uses, note: p.note, active: !!p.active, applies: ids.length ? 'some' : 'all', item_ids: ids, ...overrides };
  };
  function resetPromoForm() {
    editingPromo = null;
    $('#promo-form').reset();
    $('#p-code').disabled = false;
    $('#p-active').checked = true;
    $('input[name=p-applies][value=all]').checked = true;
    $('#promo-form-title').textContent = 'New promo code';
    $('#promo-save').textContent = 'Create code';
    $('#promo-cancel').classList.add('hidden');
    $('#promo-msg').innerHTML = '';
    renderPromoItems([]);
    promoKindUI();
  }
  $('#promo-cancel').addEventListener('click', resetPromoForm);
  $('#promo-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      if (editingPromo) await api(`/api/admin/promos/${encodeURIComponent(editingPromo)}`, { method: 'PUT', body: promoBody() });
      else await api('/api/admin/promos', { method: 'POST', body: promoBody() });
      toast(editingPromo ? 'Code updated' : 'Code created!');
      resetPromoForm();
      loadPromos();
    } catch (err) {
      $('#promo-msg').innerHTML = `<div class="notice error">${esc(err.message)}</div>`;
    }
  });
  $('#promo-list').addEventListener('click', async (e) => {
    const row = e.target.closest('[data-code]');
    if (!row) return;
    const p = promos.find((x) => x.code === row.dataset.code);
    try {
      if (e.target.closest('[data-pedit]')) {
        editingPromo = p.code;
        const ids = promoIds(p);
        $('#p-code').value = p.code;
        $('#p-code').disabled = true;
        $('#p-kind').value = p.kind;
        $('#p-value').value = p.kind === 'free_shipping' ? '' : p.value;
        $('#p-min').value = (p.min_subtotal_cents / 100).toFixed(2);
        $('#p-expires').value = p.expires || '';
        $('#p-max').value = p.max_uses;
        $('#p-note').value = p.note || '';
        $('#p-active').checked = !!p.active;
        $(`input[name=p-applies][value=${ids.length ? 'some' : 'all'}]`).checked = true;
        renderPromoItems(ids);
        $('#promo-form-title').textContent = `Edit ${p.code}`;
        $('#promo-save').textContent = 'Save changes';
        $('#promo-cancel').classList.remove('hidden');
        promoKindUI();
        $('#promo-form').scrollIntoView({ behavior: 'smooth' });
      } else if (e.target.closest('[data-ptoggle]')) {
        await api(`/api/admin/promos/${encodeURIComponent(p.code)}`, { method: 'PUT', body: promoBodyFrom(p, { active: !p.active }) });
        loadPromos();
      } else if (e.target.closest('[data-pdel]')) {
        if (!confirm(`Delete the code ${p.code}?`)) return;
        await api(`/api/admin/promos/${encodeURIComponent(p.code)}`, { method: 'DELETE' });
        loadPromos();
      }
    } catch (err) { toast(err.message, 4000); }
  });

  // ---------------- Page text & photos ----------------
  const PHOTO_SLOTS = [
    ['home_photo_1', 'Home – large circle (left)'],
    ['home_photo_2', 'Home – circle (top right)'],
    ['home_photo_3', 'Home – circle (bottom right)'],
    ['home_maker_photo', 'Home – “Meet the maker”'],
    ['custom_photo', 'Custom Orders page'],
    ['about_photo', 'About page'],
  ];
  const TEXT_FIELDS = [
    ['Banner', [['announcement', 'Announcement bar (top of every page – leave blank to hide)', 1]]],
    ['Home page – top', [['hero_eyebrow', 'Small text above the headline', 1], ['hero_title', 'Big headline', 1], ['hero_text', 'Text under the headline', 3], ['hero_button_shop', 'First button', 1], ['hero_button_custom', 'Second button', 1]]],
    ['Home page – shop section', [['featured_eyebrow', 'Small text', 1], ['featured_title', 'Heading', 1], ['featured_button', 'Button', 1]]],
    ['Home page – meet the maker', [['maker_eyebrow', 'Small text', 1], ['maker_title', 'Heading', 1], ['home_about_teaser', 'Paragraph', 5], ['maker_button', 'Button', 1]]],
    ['Home page – custom orders box', [['home_custom_eyebrow', 'Small text', 1], ['home_custom_title', 'Heading', 1], ['home_custom_text', 'Text', 2], ['home_custom_button', 'Button', 1]]],
    ['Home page – gallery section', [['home_gallery_eyebrow', 'Small text', 1], ['home_gallery_title', 'Heading', 1], ['home_gallery_button', 'Button', 1]]],
    ['About page', [['artist_name', 'Your name (About page heading)', 1], ['about_text', 'Artist statement', 16]]],
    ['Custom orders page', [['custom_intro', 'Intro text', 6]]],
    ['Shipping, care & policies page', [['shipping_text', 'Shipping', 4], ['pickup_text', 'Local pickup (public)', 3], ['care_text', 'Care instructions', 5], ['policies_text', 'Shop policies', 6]]],
    ['Private pickup info (only shown after a pickup order is paid)', [['private_pickup_address', 'Pickup address', 1], ['private_pickup_instructions', 'Pickup instructions', 2]]],
    ['Contact & social', [['business_name', 'Business name', 1], ['contact_email', 'Contact email', 1], ['instagram_url', 'Instagram link (full https:// address)', 1], ['facebook_url', 'Facebook link', 1]]],
  ];
  let content = {};

  function renderPhotoSlots() {
    $('#photo-slots').innerHTML = PHOTO_SLOTS.map(([k, label]) => {
      const isOriginal = !content[k] || content[k].startsWith('/images/');
      return `<div class="slot" data-slot="${k}">
        <div class="slot-name">${esc(label)}</div>
        <img src="${esc(content[k] || '')}" alt="">
        <span class="btn small file-btn">Replace photo<input type="file" accept="image/*" aria-label="Replace ${esc(label)}"></span>
        ${isOriginal ? '' : '<button type="button" class="linkbtn" data-reset>Use original photo</button>'}
        <span class="hint" data-status></span>
      </div>`;
    }).join('');
  }
  async function savePhoto(key, url) {
    await api('/api/admin/content', { method: 'PUT', body: { values: { [key]: url } } });
    content = await api('/api/admin/content');
    renderPhotoSlots();
  }
  $('#photo-slots').addEventListener('change', async (e) => {
    const slot = e.target.closest('[data-slot]');
    const file = e.target.files?.[0];
    if (!slot || !file) return;
    $('[data-status]', slot).textContent = 'Uploading…';
    try {
      await savePhoto(slot.dataset.slot, await upload(file, 'site'));
      toast('Photo updated on the site!');
    } catch (err) {
      $('[data-status]', slot).textContent = '';
      toast(err.message, 4000);
    }
  });
  $('#photo-slots').addEventListener('click', async (e) => {
    if (!e.target.closest('[data-reset]')) return;
    if (!confirm('Go back to the original photo?')) return;
    try { await savePhoto(e.target.closest('[data-slot]').dataset.slot, ''); toast('Original photo restored'); }
    catch (err) { toast(err.message); }
  });

  async function loadText() {
    try { content = await api('/api/admin/content'); } catch (e) { $('#text-fields').innerHTML = `<div class="notice error">${esc(e.message)}</div>`; return; }
    renderPhotoSlots();
    $('#text-fields').innerHTML = TEXT_FIELDS.map(([group, fields]) => `
      <div class="panel" style="margin-bottom:18px"><h3>${esc(group)}</h3>
        ${fields.map(([k, label, rows]) => `<div class="field"><label for="c-${k}">${esc(label)}</label>${rows > 1
          ? `<textarea id="c-${k}" data-key="${k}" rows="${rows}" style="min-height:${rows * 26}px">${esc(content[k] || '')}</textarea>`
          : `<input type="text" id="c-${k}" data-key="${k}" value="${esc(content[k] || '')}">`}</div>`).join('')}
      </div>`).join('');
  }
  loaders.text = loadText;
  async function saveText() {
    const values = {};
    $$('#text-fields [data-key]').forEach((el) => (values[el.dataset.key] = el.value));
    try { await api('/api/admin/content', { method: 'PUT', body: { values } }); toast('Text saved!'); }
    catch (err) { toast(err.message); }
  }
  $('#save-text').addEventListener('click', saveText);
  $('#save-text-2').addEventListener('click', saveText);

  // ---------------- Shipping ----------------
  let ship = {};
  let rates = [];
  const boxGuess = (l, w, h) => Math.round(2 * (l * w + l * h + w * h) * 0.0012 * 100) / 100;

  async function loadShipping() {
    const c = await api('/api/admin/content');
    try { ship = JSON.parse(c.private_shipping || '{}'); } catch { ship = {}; }
    try { rates = JSON.parse(c.private_usps_rates || '[]'); } catch { rates = []; }
    ship.boxes ||= [];
    ship.defaultDims ||= { l: 5, w: 5, h: 5 };
    $('#s-wrap').value = ship.wrapInches ?? 2;
    $('#s-wrapdens').value = ship.wrapLbPerCuFt ?? 0.6;
    $('#s-extra').value = ship.extraLbPerBox ?? 0.25;
    $('#s-dl').value = ship.defaultDims.l;
    $('#s-dw').value = ship.defaultDims.w;
    $('#s-dh').value = ship.defaultDims.h;
    $('#s-split').checked = ship.allowSplit !== false;
    $('#s-handling').value = ship.handlingFee ?? 0;
    $('#s-free').value = ship.freeShippingOver ?? 0;
    $('#s-pickup').checked = !!ship.pickupEnabled;
    $('#s-city').value = ship.pickupCity || '';
    $('#s-ratesnote').value = c.private_usps_rates_note || '';
    $('#s-zones').value = c.private_usps_zones || '';
    zoneTextCache = c.private_usps_zones || '';
    renderBoxes();
    renderRates();
    if (!items.length) { try { ({ items } = await api('/api/admin/items')); } catch {} }
    if (!$('#calc-rows').children.length) addCalcRow(items.length ? 'item' : 'custom');
  }
  loaders.shipping = loadShipping;

  function renderBoxes() {
    $('#box-table').innerHTML = `<tr><th>Use</th><th>Length</th><th>Width</th><th>Height</th><th>Box weight (lb)</th><th></th></tr>` +
      ship.boxes.map((b, n) => `<tr data-bi="${n}">
        <td class="c"><input type="checkbox" data-bf="on" ${b.on !== false ? 'checked' : ''}></td>
        <td><input type="number" step="0.25" min="1" data-bf="l" value="${b.l}"></td>
        <td><input type="number" step="0.25" min="1" data-bf="w" value="${b.w}"></td>
        <td><input type="number" step="0.25" min="1" data-bf="h" value="${b.h}"></td>
        <td><input type="number" step="0.01" min="0" data-bf="lbs" value="${b.lbs}"></td>
        <td><button type="button" class="icon-btn" data-delbox title="Remove">✕</button></td></tr>`).join('');
  }
  function readBoxes() {
    ship.boxes = $$('#box-table tr[data-bi]').map((tr) => {
      const v = (f) => Number($(`[data-bf=${f}]`, tr).value) || 0;
      const b = { l: v('l'), w: v('w'), h: v('h'), lbs: v('lbs'), on: $('[data-bf=on]', tr).checked };
      if (!b.lbs && b.l && b.w && b.h) b.lbs = boxGuess(b.l, b.w, b.h);
      return b;
    }).filter((b) => b.l > 0 && b.w > 0 && b.h > 0);
  }
  $('#box-table').addEventListener('click', (e) => {
    const tr = e.target.closest('[data-delbox]')?.closest('tr');
    if (!tr) return;
    readBoxes();
    ship.boxes.splice(Number(tr.dataset.bi), 1);
    renderBoxes();
  });
  $('#box-table').addEventListener('change', (e) => {
    if (!['l', 'w', 'h'].includes(e.target.dataset.bf)) return;
    const tr = e.target.closest('tr');
    const v = (k) => Number($(`[data-bf=${k}]`, tr).value) || 0;
    if (v('l') && v('w') && v('h')) $('[data-bf=lbs]', tr).value = boxGuess(v('l'), v('w'), v('h'));
  });
  $('#add-box').addEventListener('click', () => {
    readBoxes();
    ship.boxes.push({ l: 12, w: 12, h: 12, lbs: boxGuess(12, 12, 12), on: true });
    renderBoxes();
  });

  function renderRates() {
    $('#rate-table').innerHTML = `<tr><th>Weight not over</th>${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((z) => `<th>Zone ${z}</th>`).join('')}</tr>` +
      rates.map((r, i) => `<tr><td>${esc(/^\d+$/.test(r.w) ? `${r.w} lb` : r.w)}</td>${r.p.map((p, z) => `<td><input type="number" step="0.01" min="0" data-ri="${i}" data-rz="${z}" value="${Number(p).toFixed(2)}"></td>`).join('')}</tr>`).join('');
  }
  const readRates = () => $$('#rate-table [data-ri]').forEach((el) => { rates[el.dataset.ri].p[el.dataset.rz] = Number(el.value) || 0; });

  function readShip() {
    readBoxes();
    readRates();
    ship.wrapInches = Number($('#s-wrap').value) || 0;
    ship.wrapLbPerCuFt = Number($('#s-wrapdens').value) || 0;
    ship.extraLbPerBox = Number($('#s-extra').value) || 0;
    ship.defaultDims = { l: Number($('#s-dl').value) || 5, w: Number($('#s-dw').value) || 5, h: Number($('#s-dh').value) || 5 };
    ship.allowSplit = $('#s-split').checked;
    ship.handlingFee = Number($('#s-handling').value) || 0;
    ship.freeShippingOver = Number($('#s-free').value) || 0;
    ship.pickupEnabled = $('#s-pickup').checked;
    ship.pickupCity = $('#s-city').value;
    return ship;
  }

  $('#save-ship').addEventListener('click', async () => {
    const s = readShip();
    if (!s.boxes.some((b) => b.on !== false)) return toast('Turn on at least one box size.');
    try {
      await api('/api/admin/content', {
        method: 'PUT',
        body: { values: {
          private_shipping: JSON.stringify(s),
          private_usps_rates: JSON.stringify(rates),
          private_usps_rates_note: $('#s-ratesnote').value,
          private_usps_zones: $('#s-zones').value,
        } },
      });
      zoneTextCache = $('#s-zones').value;
      toast('Shipping settings saved!');
      renderBoxes();
    } catch (err) { toast(err.message, 4000); }
  });

  $('#z-test').addEventListener('input', async (e) => {
    const zip = e.target.value.replace(/\D/g, '').slice(0, 5);
    e.target.value = zip;
    if (zip.length !== 5) { $('#z-result').textContent = ''; return; }
    try {
      const q = await api('/api/admin/ship-calc', { method: 'POST', body: { zip, pieces: [{ title: 'x', lbs: 1, l: 1, w: 1, h: 1 }], zones: $('#s-zones').value } });
      $('#z-result').textContent = `Zone ${q.zone}`;
    } catch (err) { $('#z-result').textContent = err.message; }
  });

  function addCalcRow(kind) {
    const row = document.createElement('div');
    row.className = `calc-row ${kind === 'custom' ? 'custom' : ''}`;
    row.dataset.kind = kind;
    if (kind === 'item') {
      row.innerHTML = `<select data-c="id">${items.map((i) => `<option value="${esc(i.id)}">${esc(i.title)}${hasDims(i) ? '' : ' (no size – using default)'}</option>`).join('') || '<option value="">No shop items yet</option>'}</select>
        <input type="number" min="1" value="1" data-c="qty" aria-label="Quantity">
        <button type="button" class="icon-btn" data-crm title="Remove">✕</button>`;
    } else {
      row.innerHTML = `<input type="text" data-c="title" value="Custom piece" aria-label="Name">
        <div class="dims"><input type="number" step="0.25" data-c="l" placeholder="L" value="5"><span>×</span><input type="number" step="0.25" data-c="w" placeholder="W" value="4"><span>×</span><input type="number" step="0.25" data-c="h" placeholder="H" value="4.5"></div>
        <input type="number" step="0.05" data-c="lbs" value="1" aria-label="Weight lb" title="Weight (lb)">
        <input type="number" min="1" value="1" data-c="qty" aria-label="Quantity">
        <button type="button" class="icon-btn" data-crm title="Remove">✕</button>`;
    }
    $('#calc-rows').appendChild(row);
  }
  $('#calc-add-item').addEventListener('click', () => addCalcRow('item'));
  $('#calc-add-custom').addEventListener('click', () => addCalcRow('custom'));
  $('#calc-rows').addEventListener('click', (e) => { if (e.target.closest('[data-crm]')) e.target.closest('.calc-row').remove(); });
  $('#calc-zip').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 5); });
  $('#calc-run').addEventListener('click', async () => {
    const pieces = $$('#calc-rows .calc-row').map((r) => {
      const v = (c) => $(`[data-c=${c}]`, r)?.value;
      return r.dataset.kind === 'item' ? { id: v('id'), qty: v('qty') } : { title: v('title'), l: v('l'), w: v('w'), h: v('h'), lbs: v('lbs'), qty: v('qty') };
    }).filter((p) => p.id || p.title);
    if (!pieces.length) return toast('Add a piece first.');
    readShip();
    try {
      const q = await api('/api/admin/ship-calc', { method: 'POST', body: { zip: $('#calc-zip').value, pieces, settings: ship, rates, zones: $('#s-zones').value } });
      $('#calc-result').innerHTML = planHtml(q);
    } catch (err) {
      $('#calc-result').innerHTML = `<div class="notice error" style="margin-top:14px">${esc(err.message)}</div>`;
    }
  });

  // ---------------- Start ----------------
  (async () => {
    try {
      meInfo = await api('/api/admin/me');
      $('#who').innerHTML = `Signed in as ${esc(meInfo.email)}${meInfo.stripe_mode === 'test' ? ' · <span class="pill hold">Stripe test mode</span>' : ''} · <a href="/">View site</a>`;
      const warn = [];
      if (!meInfo.storage) warn.push('Photo storage (R2 binding <strong>BUCKET</strong>) is not connected – photo uploads won’t work.');
      if (!meInfo.stripe) warn.push('Stripe secret key (<strong>STRIPE_SECRET_KEY</strong>) is not set – checkout won’t work.');
      $('#setup-warnings').innerHTML = warn.map((w) => `<div class="notice error">${w} See SETUP-GUIDE.md.</div>`).join('');
    } catch {
      return;
    }
    const start = location.hash.slice(1);
    showTab(['items', 'gallery', 'orders', 'requests', 'promos', 'text', 'shipping'].includes(start) ? start : 'items');
  })();
})();
