/*
 * Heaven To Earth — Booking selector modal.
 *
 * Powers every general "Book Session" button (site nav + hero CTAs) across all
 * pages. When clicked, it opens a branded popup that lists the sessions that
 * are currently open for booking (pulled live from Supabase), lets the client
 * pick one, and forwards them to that session's Cal.com page.
 *
 * Per-package buttons on packages.html use their own cal_link directly and do
 * not need this modal.
 *
 * No extra libraries: package data is read via the Supabase REST API using the
 * public anon key + URL already defined in assets/app-config.js (RLS keeps it
 * safe). Falls back to PRIMARY_CAL_LINK / coming-soon.html if anything fails.
 */
(function () {
  var NAVY = '#0D1F30', GOLD = '#D4AF37', IVORY = '#F9F7F2', CREAM = '#F0EBE0';
  var injected = false;
  var cache = null; // { open: bool, packages: [] }

  function cfg() { return window.H2E_CONFIG || {}; }

  function fallback() {
    window.location.href = cfg().PRIMARY_CAL_LINK || 'coming-soon.html';
  }

  function fmtPrice(p) {
    if (p.price_label) return p.price_label;
    if (p.price == null) return '';
    var n = Number(p.price);
    if (n === 0) return 'Free';
    return '$' + (n % 1 === 0 ? n.toFixed(0) : n.toFixed(2));
  }

  function fmtMeta(p) {
    var bits = [];
    if (p.duration_minutes) bits.push(p.duration_minutes + ' min');
    if (p.session_count && p.session_count > 1) bits.push(p.session_count + ' sessions');
    return bits.join(' \u00b7 ');
  }

  function injectStyles() {
    var css =
      '.h2e-bk-overlay{position:fixed;inset:0;z-index:99999;display:none;align-items:center;justify-content:center;' +
      'background:rgba(13,31,48,0.55);backdrop-filter:blur(4px);padding:20px;}' +
      '.h2e-bk-overlay.show{display:flex;}' +
      '.h2e-bk-modal{background:' + IVORY + ';width:100%;max-width:520px;max-height:90vh;overflow:auto;' +
      'border:1px solid rgba(212,175,55,0.35);box-shadow:0 30px 80px rgba(0,0,0,0.35);position:relative;' +
      'font-family:Montserrat,Arial,sans-serif;animation:h2eBkIn .25s ease;}' +
      '@keyframes h2eBkIn{from{opacity:0;transform:translateY(16px);}to{opacity:1;transform:none;}}' +
      '.h2e-bk-head{background:' + NAVY + ';padding:28px 32px;text-align:center;}' +
      '.h2e-bk-eyebrow{color:' + GOLD + ';font-size:11px;letter-spacing:0.18em;text-transform:uppercase;font-weight:600;}' +
      ".h2e-bk-head h2{color:" + IVORY + ";font-family:'Playfair Display',Georgia,serif;font-size:26px;margin:10px 0 6px;font-weight:600;}" +
      '.h2e-bk-head p{color:rgba(249,247,242,0.7);font-size:13px;margin:0;}' +
      '.h2e-bk-close{position:absolute;top:14px;right:16px;background:none;border:none;color:' + IVORY + ';' +
      'font-size:26px;line-height:1;cursor:pointer;opacity:0.7;}' +
      '.h2e-bk-close:hover{opacity:1;}' +
      '.h2e-bk-list{padding:22px 26px 4px;display:flex;flex-direction:column;gap:12px;}' +
      '.h2e-bk-opt{display:flex;align-items:center;gap:14px;border:1.5px solid rgba(13,31,48,0.14);' +
      'background:#fff;padding:16px 18px;cursor:pointer;transition:border-color .15s,box-shadow .15s;}' +
      '.h2e-bk-opt:hover{border-color:' + GOLD + ';}' +
      '.h2e-bk-opt.sel{border-color:' + GOLD + ';box-shadow:0 0 0 3px rgba(212,175,55,0.18);}' +
      '.h2e-bk-radio{width:20px;height:20px;border-radius:50%;border:2px solid rgba(13,31,48,0.3);flex:0 0 auto;position:relative;}' +
      '.h2e-bk-opt.sel .h2e-bk-radio{border-color:' + GOLD + ';}' +
      '.h2e-bk-opt.sel .h2e-bk-radio:after{content:"";position:absolute;inset:3px;border-radius:50%;background:' + GOLD + ';}' +
      '.h2e-bk-info{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;text-align:left;}' +
      ".h2e-bk-name{font-family:'Playfair Display',Georgia,serif;font-size:17px;color:" + NAVY + ";font-weight:600;}" +
      '.h2e-bk-meta{font-size:12px;color:#6b7480;margin-top:3px;}' +
      '.h2e-bk-price{font-size:16px;font-weight:700;color:' + NAVY + ';white-space:nowrap;}' +
      '.h2e-bk-foot{padding:18px 26px 26px;}' +
      '.h2e-bk-continue{width:100%;background:' + NAVY + ';color:' + IVORY + ';border:none;padding:15px;' +
      'font-size:12px;font-weight:600;letter-spacing:0.14em;text-transform:uppercase;cursor:pointer;transition:background .15s;}' +
      '.h2e-bk-continue:hover:not(:disabled){background:#12293f;}' +
      '.h2e-bk-continue:disabled{opacity:0.4;cursor:not-allowed;}' +
      '.h2e-bk-msg{padding:34px 30px;text-align:center;color:#4a5560;font-size:14px;line-height:1.7;}' +
      '.h2e-bk-msg a{color:' + NAVY + ';font-weight:600;}' +
      '.h2e-bk-spin{width:28px;height:28px;border:3px solid rgba(13,31,48,0.15);border-top-color:' + GOLD + ';' +
      'border-radius:50%;margin:34px auto;animation:h2eBkSpin .8s linear infinite;}' +
      '@keyframes h2eBkSpin{to{transform:rotate(360deg);}}';
    var s = document.createElement('style');
    s.textContent = css;
    document.head.appendChild(s);
  }

  var overlay, listEl, footEl, continueBtn, selected = null;

  function buildModal() {
    overlay = document.createElement('div');
    overlay.className = 'h2e-bk-overlay';
    overlay.innerHTML =
      '<div class="h2e-bk-modal" role="dialog" aria-modal="true" aria-label="Book a session">' +
      '<button class="h2e-bk-close" aria-label="Close">&times;</button>' +
      '<div class="h2e-bk-head"><div class="h2e-bk-eyebrow">Book a Session</div>' +
      '<h2>Choose your session</h2><p>Select the session you\u2019d like to schedule.</p></div>' +
      '<div class="h2e-bk-body"><div class="h2e-bk-spin"></div></div>' +
      '</div>';
    document.body.appendChild(overlay);

    overlay.querySelector('.h2e-bk-close').addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  }

  function renderBody() {
    var body = overlay.querySelector('.h2e-bk-body');
    if (!cache || !cache.open) {
      body.innerHTML = '<div class="h2e-bk-msg">Online booking is currently closed.<br/>' +
        'Please <a href="contact.html">contact us</a> to schedule a session.</div>';
      return;
    }
    var pkgs = cache.packages;
    if (!pkgs.length) {
      body.innerHTML = '<div class="h2e-bk-msg">No sessions are open for booking right now.<br/>' +
        'Please <a href="contact.html">contact us</a> and we\u2019ll help you book.</div>';
      return;
    }
    selected = null;
    var items = pkgs.map(function (p, i) {
      return '<label class="h2e-bk-opt" data-i="' + i + '">' +
        '<span class="h2e-bk-radio"></span>' +
        '<span class="h2e-bk-info"><span class="h2e-bk-name">' + esc(p.name) + '</span>' +
        (fmtMeta(p) ? '<span class="h2e-bk-meta">' + esc(fmtMeta(p)) + '</span>' : '') + '</span>' +
        '<span class="h2e-bk-price">' + esc(fmtPrice(p)) + '</span></label>';
    }).join('');
    body.innerHTML =
      '<div class="h2e-bk-list">' + items + '</div>' +
      '<div class="h2e-bk-foot"><button class="h2e-bk-continue" disabled>Continue to Booking</button></div>';

    listEl = body.querySelector('.h2e-bk-list');
    continueBtn = body.querySelector('.h2e-bk-continue');

    listEl.querySelectorAll('.h2e-bk-opt').forEach(function (opt) {
      opt.addEventListener('click', function (e) {
        e.preventDefault();
        listEl.querySelectorAll('.h2e-bk-opt').forEach(function (o) { o.classList.remove('sel'); });
        opt.classList.add('sel');
        selected = pkgs[Number(opt.getAttribute('data-i'))];
        continueBtn.disabled = false;
      });
    });
    continueBtn.addEventListener('click', function () {
      if (!selected || !selected.cal_link) return;
      // Open the Cal.com booker as a popup on our own site; cal-embed.js handles
      // the post-booking redirect to the intake form. Fall back to a direct
      // redirect if the embed helper is unavailable.
      if (window.H2ECal && window.H2ECal.book(selected.cal_link)) {
        close();
      } else {
        window.location.href = selected.cal_link;
      }
    });
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function loadData() {
    var c = cfg();
    if (!c.SUPABASE_URL || !c.SUPABASE_ANON_KEY) return Promise.reject('no config');
    var headers = { apikey: c.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + c.SUPABASE_ANON_KEY };
    var base = c.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1';
    return Promise.all([
      fetch(base + '/app_settings?select=value&key=eq.bookings_open', { headers }).then(function (r) { return r.json(); }),
      fetch(base + '/packages?select=slug,name,category,price,price_label,duration_minutes,session_count,is_active,is_bookable,spots_limit,spots_claimed,cal_link,sort_order&order=sort_order.asc', { headers }).then(function (r) { return r.json(); }),
    ]).then(function (res) {
      var settings = res[0], packages = res[1];
      var open = true;
      if (Array.isArray(settings) && settings[0] && settings[0].value) open = settings[0].value.open !== false;
      var list = (Array.isArray(packages) ? packages : []).filter(function (p) {
        if (!p.is_active || !p.is_bookable || !p.cal_link) return false;
        if (p.category === 'promo' && p.spots_limit != null) {
          if (Math.max(Number(p.spots_limit) - Number(p.spots_claimed || 0), 0) <= 0) return false;
        }
        return true;
      });
      cache = { open: open, packages: list };
      return cache;
    });
  }

  function open() {
    if (!injected) { injectStyles(); buildModal(); injected = true; }
    overlay.classList.add('show');
    document.body.style.overflow = 'hidden';

    if (cache) { renderBody(); return; }
    overlay.querySelector('.h2e-bk-body').innerHTML = '<div class="h2e-bk-spin"></div>';
    loadData().then(renderBody).catch(function () {
      // Could not reach Supabase: send them to the general Cal.com page instead.
      close();
      fallback();
    });
  }

  function close() {
    if (overlay) overlay.classList.remove('show');
    document.body.style.overflow = '';
  }

  // Booking buttons across the site call openCalendly(). Only the floating
  // bottom-right CTA (id="float-cta") opens the session-picker popup; every
  // other button (nav + hero CTAs) goes straight to the packages page.
  window.openCalendly = function (e) {
    if (e && e.preventDefault) e.preventDefault();
    var el = e && (e.currentTarget || e.target);
    var isFloat = !!(el && (el.id === 'float-cta' || (el.closest && el.closest('#float-cta'))));
    if (isFloat) {
      open();
    } else {
      window.location.href = 'packages.html';
    }
    return false;
  };
  window.H2EBooking = { open: open, close: close };
})();
