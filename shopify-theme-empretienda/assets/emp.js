/* Copia Empretienda: carrito lateral, menú de celular, ventanas, ficha de producto y aviso de cookies. */
(function () {
  'use strict';
  var D = document, B = D.body, E = window.EMP || {};
  var root = (window.Shopify && Shopify.routes && Shopify.routes.root) || '/';
  var TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg>';
  var CARRO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5.2 4H2V2h4.6l.9 2H21l-3.5 8.5H8.4l-.9 2H19v2H4.3l2.3-4.6L5.2 4z"/></svg>';

  function $(s, c) { return (c || D).querySelector(s); }
  function $$(s, c) { return Array.prototype.slice.call((c || D).querySelectorAll(s)); }
  function money(c) { return '$' + Math.round(c / 100).toLocaleString('es-AR'); }
  function esc(s) { var d = D.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; }
  function txt(sel, value, ctx) { $$(sel, ctx).forEach(function (n) { n.textContent = value; }); }
  function json(url, opt) {
    opt = opt || {};
    opt.credentials = 'same-origin';
    opt.headers = Object.assign({ Accept: 'application/json' }, opt.headers || {});
    return fetch(url, opt).then(function (r) { return r.json(); });
  }
  function post(url, body) {
    return json(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  function lock() { D.documentElement.style.overflow = 'hidden'; }
  function closeAll() {
    B.classList.remove('emp-menu-open', 'emp-cart-open');
    $$('.emp-modal.is-open').forEach(function (m) { m.classList.remove('is-open'); });
    D.documentElement.style.overflow = '';
  }

  /* ---------- Carrito lateral ---------- */
  var Cart = {
    box: $('#emp-cart'),
    open: function () {
      if (!this.box) { location.href = root + 'cart'; return; }
      closeAll();
      B.classList.add('emp-cart-open');
      lock();
      this.refresh();
    },
    refresh: function () {
      var s = this;
      return json(root + 'cart.js').then(function (c) { s.render(c); return c; });
    },
    change: function (key, qty) {
      var s = this;
      if (s.box) s.box.classList.add('is-busy');
      return post(root + 'cart/change.js', { id: key, quantity: qty })
        .then(function (c) { if (c && c.items) s.render(c); else return s.refresh(); })
        .catch(function () { return s.refresh(); });
    },
    render: function (c) {
      txt('[data-emp-cart-count]', c.item_count);
      if (!this.box) return;
      this.box.classList.remove('is-busy');
      this.box.classList.toggle('is-empty', !c.items.length);
      var h = '';
      c.items.forEach(function (it) {
        var meta = [];
        (it.options_with_values || []).forEach(function (o) {
          if (o.value === 'Default Title') return;
          // Atributos de Empretienda que viajan unidos en una sola opción ("A + B" = "va · vb"): se muestran separados.
          var ns = String(o.name).split(' + '), vs = String(o.value).split(' \u00b7 ');
          if (ns.length > 1 && ns.length === vs.length) {
            ns.forEach(function (n, i) { meta.push(esc(n) + ': ' + esc(vs[i])); });
          } else {
            meta.push(esc(o.name) + ': ' + esc(o.value));
          }
        });
        Object.keys(it.properties || {}).forEach(function (k) {
          if (k.charAt(0) !== '_' && it.properties[k]) meta.push(esc(k) + ': ' + esc(it.properties[k]));
        });
        var img = it.image ? it.image + (it.image.indexOf('?') > -1 ? '&' : '?') + 'width=120' : '';
        h += '<li class="emp-cart__item">' +
          '<a class="emp-cart__thumb" href="' + it.url + '">' + (img ? '<img src="' + img + '" alt="">' : '') + '</a>' +
          '<div class="emp-cart__info"><a class="emp-cart__title" href="' + it.url + '">' + esc(it.product_title) + '</a>' +
          (meta.length ? '<p class="emp-cart__meta">' + meta.join(' - ') + '</p>' : '') +
          '<div class="emp-qty"><button type="button" data-emp-qty="' + (it.quantity - 1) + '" data-key="' + it.key + '" aria-label="Quitar uno">&minus;</button>' +
          '<span>' + it.quantity + '</span>' +
          '<button type="button" data-emp-qty="' + (it.quantity + 1) + '" data-key="' + it.key + '" aria-label="Agregar uno">+</button></div></div>' +
          '<div class="emp-cart__price">' + money(it.final_line_price) + '</div>' +
          '<button type="button" class="emp-cart__del" data-emp-qty="0" data-key="' + it.key + '" aria-label="Eliminar">' + TRASH + '</button></li>';
      });
      var list = $('#emp-cart-items');
      if (list) list.innerHTML = h;
      txt('[data-emp-subtotal]', money(c.items_subtotal_price));
      txt('[data-emp-total]', money(c.total_price));
      var drow = $('[data-emp-discount-row]');
      if (drow) { drow.hidden = !(c.total_discount > 0); txt('[data-emp-discount]', '-' + money(c.total_discount || 0)); }
      var tb = $('[data-emp-cart-transf]');
      if (tb) {
        var pct = +E.transf || 0, save = Math.round(c.total_price * pct / 100);
        tb.hidden = !(pct > 0 && c.total_price > 0);
        txt('[data-emp-save]', money(save));
        txt('[data-emp-total-transf]', money(c.total_price - save));
      }
    }
  };
  window.EmpCart = Cart;

  /* ---------- Clics generales ---------- */
  D.addEventListener('click', function (e) {
    var t = e.target, el;
    if (!t.closest) return;
    if ((el = t.closest('[data-emp-open]'))) {
      e.preventDefault();
      if (el.getAttribute('data-emp-open') === 'cart') Cart.open();
      else { closeAll(); B.classList.add('emp-menu-open'); lock(); }
      return;
    }
    if ((el = t.closest('[data-emp-modal]'))) {
      e.preventDefault();
      var m = $(el.getAttribute('data-emp-modal'));
      if (m) { m.classList.add('is-open'); lock(); }
      return;
    }
    if ((el = t.closest('[data-emp-close]'))) { e.preventDefault(); closeAll(); return; }
    if (t.classList.contains('emp-modal')) { closeAll(); return; }
    if ((el = t.closest('[data-emp-qty]'))) { Cart.change(el.getAttribute('data-key'), +el.getAttribute('data-emp-qty')); return; }
    if ((el = t.closest('.emp-carw__nav'))) {
      var car = $('.emp-carousel', el.parentNode);
      if (car) car.scrollBy({ left: (el.classList.contains('prev') ? -1 : 1) * car.clientWidth, behavior: 'smooth' });
    }
  });
  D.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAll(); });

  /* ---------- Envío y descuento dentro del carrito ---------- */
  var ship = $('#emp-ship');
  if (ship) {
    var prov = $('select[name=province]', ship);
    try {
      var opt = $('#emp-countries option[value="Argentina"]');
      var list = JSON.parse(opt.getAttribute('data-provinces'));
      if (list.length) {
        prov.innerHTML = '<option value="">Provincia</option>' + list.map(function (p) {
          return '<option value="' + esc(p[0]) + '">' + esc(p[1]) + '</option>';
        }).join('');
      }
    } catch (err) { /* queda la lista fija */ }
    ship.addEventListener('submit', function (e) {
      e.preventDefault();
      var out = $('#emp-ship-out');
      out.textContent = 'Calculando…';
      var q = 'shipping_address%5Bzip%5D=' + encodeURIComponent(ship.zip.value.trim()) +
        '&shipping_address%5Bcountry%5D=Argentina&shipping_address%5Bprovince%5D=' + encodeURIComponent(prov.value);
      json(root + 'cart/shipping_rates.json?' + q).then(function (r) {
        if (r.shipping_rates && r.shipping_rates.length) {
          out.innerHTML = r.shipping_rates.map(function (x) {
            var p = Math.round(parseFloat(x.price) * 100);
            return '<div class="emp-rate"><span>' + esc(x.name) + '</span><strong>' + (p ? money(p) : 'Gratis') + '</strong></div>';
          }).join('');
        } else {
          out.textContent = 'No encontramos envíos para ese código postal. Vas a ver el costo exacto al iniciar la compra.';
        }
      }).catch(function () {
        out.textContent = 'No pudimos calcular el envío. Vas a ver el costo exacto al iniciar la compra.';
      });
    });
  }
  var disc = $('#emp-disc');
  if (disc) {
    disc.addEventListener('submit', function (e) {
      e.preventDefault();
      var out = $('#emp-disc-out'), code = disc.code.value.trim();
      if (!code) return;
      out.textContent = 'Aplicando…';
      post(root + 'cart/update.js', { discount: code }).then(function (c) {
        var ok = (c.discount_codes || []).some(function (d) {
          return d.code && d.code.toLowerCase() === code.toLowerCase() && d.applicable;
        });
        out.textContent = ok ? 'Descuento aplicado.' : 'Ese código no es válido para este carrito.';
        if (c.items) Cart.render(c);
      }).catch(function () { out.textContent = 'No pudimos aplicar el código.'; });
    });
  }

  /* ---------- Ficha de producto ---------- */
  var P = $('[data-emp-product]');
  if (P) {
    var vars = [];
    try { vars = JSON.parse($('#emp-product-json').textContent); } catch (err) { vars = []; }
    var form = $('form[data-emp-form]', P);
    var idIn = form && $('input[name=id]', form);
    var btn = $('#emp-add');
    var gal = $('[data-emp-gal]', P);
    var track = gal && $('.emp-gal__track', gal);
    var dots = gal ? $$('.emp-gal__dots button', gal) : [];

    var galIdx = function () { return track ? Math.round(track.scrollLeft / track.clientWidth) : 0; };
    var galGo = function (i) {
      if (!track) return;
      var n = track.children.length;
      track.scrollTo({ left: track.clientWidth * ((i + n) % n), behavior: 'smooth' });
    };
    if (track) {
      var pv = $('.prev', gal), nx = $('.next', gal), tk;
      if (pv) pv.addEventListener('click', function () { galGo(galIdx() - 1); });
      if (nx) nx.addEventListener('click', function () { galGo(galIdx() + 1); });
      dots.forEach(function (d, i) { d.addEventListener('click', function () { galGo(i); }); });
      track.addEventListener('scroll', function () {
        clearTimeout(tk);
        tk = setTimeout(function () {
          var k = galIdx();
          dots.forEach(function (d, i) { d.classList.toggle('is-on', i === k); });
        }, 80);
      }, { passive: true });
    }

    var paint = function (v) {
      if (!v) return;
      var off = v.compare_at_price > v.price ? Math.round((v.compare_at_price - v.price) / v.compare_at_price * 100) : 0;
      txt('[data-emp-price]', money(v.price), P);
      $$('[data-emp-compare]', P).forEach(function (n) { n.hidden = !off; n.textContent = money(v.compare_at_price || 0); });
      $$('[data-emp-off]', P).forEach(function (n) { n.hidden = !off; n.textContent = off + '% OFF'; });
      $$('[data-emp-relampago]', P).forEach(function (n) { n.hidden = !(E.relampago > 0 && off >= E.relampago); });
      txt('[data-emp-transf]', money(v.price * (100 - (+E.transf || 0)) / 100));
      var n = v.price > (+E.umbral || 0) * 100 ? (+E.cuotasAlto || 1) : (+E.cuotas || 1);
      txt('[data-emp-cuotas-n]', n);
      txt('[data-emp-cuotas-v]', money(v.price / n));
      $$('[data-emp-cuotas-list]').forEach(function (l) {
        var max = +l.getAttribute('data-emp-cuotas-list'), h = '';
        for (var i = 1; i <= max; i++) {
          h += '<div class="emp-rate"><span>' + (i === 1 ? '1 pago de' : i + ' cuotas sin interés de') + '</span><strong>' + money(v.price / i) + '</strong></div>';
        }
        l.innerHTML = h;
      });
      if (btn) { btn.disabled = !v.available; btn.textContent = v.available ? 'Agregar al carrito' : 'Sin stock'; }
    };
    var current = function () {
      var id = idIn ? +idIn.value : 0;
      return vars.filter(function (v) { return v.id === id; })[0] || vars[0];
    };
    $$('[data-emp-opt]', P).forEach(function (s) {
      s.addEventListener('change', function () {
        var chosen = [];
        $$('[data-emp-opt]', P).forEach(function (x) {
          var i = +x.getAttribute('data-emp-opt');
          chosen[i] = chosen[i] === undefined ? x.value : chosen[i] + ' \u00b7 ' + x.value;
        });
        var v = vars.filter(function (x) { return x.options.every(function (val, i) { return val === chosen[i]; }); })[0];
        if (!v) { if (btn) { btn.disabled = true; btn.textContent = 'No disponible'; } return; }
        idIn.value = v.id;
        paint(v);
        try { var u = new URL(location.href); u.searchParams.set('variant', v.id); history.replaceState(null, '', u); } catch (err) { /* sin historial */ }
        if (v.featured_media) {
          var slide = $('[data-media-id="' + v.featured_media.id + '"]', P);
          if (slide) galGo($$('.emp-gal__slide', P).indexOf(slide));
        }
      });
    });
    paint(current());

    if (form && btn) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (btn.disabled) return;
        var err = $('.emp-form__err', form);
        if (err) err.hidden = true;
        btn.classList.add('is-busy');
        fetch(root + 'cart/add.js', {
          method: 'POST', credentials: 'same-origin',
          headers: { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
          body: new FormData(form)
        }).then(function (r) { return r.json(); }).then(function (j) {
          btn.classList.remove('is-busy');
          if (j.status) {
            if (err) { err.textContent = j.description || j.message || 'No se pudo agregar el producto.'; err.hidden = false; }
          } else Cart.open();
        }).catch(function () { btn.classList.remove('is-busy'); location.href = root + 'cart'; });
      });
      if ('IntersectionObserver' in window) {
        var st = D.createElement('button');
        st.type = 'button';
        st.className = 'emp-sticky-atc';
        st.setAttribute('aria-label', 'Agregar al carrito');
        st.innerHTML = CARRO + '<span>Agregar al carrito</span>';
        B.appendChild(st);
        st.addEventListener('click', function () { btn.click(); });
        new IntersectionObserver(function (x) { st.classList.toggle('is-on', !x[0].isIntersecting); }, { threshold: 0 }).observe(btn);
      }
    }
  }

  /* ---------- "También te puede gustar" ---------- */
  var rel = $('[data-emp-related]');
  if (rel && rel.getAttribute('data-cat')) {
    /* Producto copiado de Empretienda: mostramos otros de su misma categoría. */
    fetch(rel.getAttribute('data-cat-url'), { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (t) {
      var d = new DOMParser().parseFromString(t, 'text/html');
      var yo = rel.getAttribute('data-h'), max = +rel.getAttribute('data-limite') || 8;
      var cs = $$('[data-emp-grid] .emp-card', d).filter(function (c) { return c.getAttribute('data-h') !== yo; }).slice(0, max);
      if (!cs.length) return;
      var h = '<h2>' + esc(rel.getAttribute('data-titulo')) + '</h2><div class="emp-carw"><button type="button" class="emp-carw__nav prev" aria-label="Anterior">&#8249;</button><div class="emp-carousel">';
      cs.forEach(function (c) {
        $$('.emp-card__offer:not(.emp-card__nostock)', c).forEach(function (b) { b.remove(); });
        h += c.outerHTML;
      });
      rel.innerHTML = h + '</div><button type="button" class="emp-carw__nav next" aria-label="Siguiente">&#8250;</button></div>';
    }).catch(function () { /* sin relacionados */ });
  } else if (rel && rel.getAttribute('data-url') && !rel.children.length) {
    fetch(rel.getAttribute('data-url')).then(function (r) { return r.text(); }).then(function (t) {
      var d = D.createElement('div');
      d.innerHTML = t;
      var n = $('[data-emp-related]', d);
      if (n && n.children.length) rel.innerHTML = n.innerHTML;
    }).catch(function () { /* sin recomendaciones */ });
  }

  /* ---------- Orden de una categoría copiada de Empretienda ---------- */
  var ord = $('[data-emp-orden]'), grid = $('[data-emp-grid]');
  if (ord && grid) {
    var cards = $$('.emp-card', grid);
    cards.forEach(function (c, i) { c.empPos = i; });
    ord.addEventListener('change', function () {
      var m = +ord.value;
      cards.slice().sort(function (a, b) {
        var pa = +a.getAttribute('data-precio'), pb = +b.getAttribute('data-precio');
        if (m === 1) return b.empPos - a.empPos;
        if (m === 2) return pa - pb || a.empPos - b.empPos;
        if (m === 3) return pb - pa || a.empPos - b.empPos;
        return a.empPos - b.empPos;
      }).forEach(function (c) { grid.appendChild(c); });
    });
  }

  /* ---------- Aviso de cookies ---------- */
  var ck = $('#emp-cookie');
  if (ck) {
    var seen = false;
    try { seen = !!localStorage.getItem('empCookie'); } catch (err) { seen = false; }
    ck.hidden = seen;
    var cx = $('button', ck);
    if (cx) cx.addEventListener('click', function () {
      ck.hidden = true;
      try { localStorage.setItem('empCookie', '1'); } catch (err) { /* sin almacenamiento */ }
    });
  }
})();
