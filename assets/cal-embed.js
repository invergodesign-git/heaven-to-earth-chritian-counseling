/*
 * Heaven To Earth — Cal.com embed + post-booking redirect.
 *
 * The Cal.com cloud free plan does NOT offer server-side "Redirect on booking"
 * (that is a paid Teams feature). Instead we embed the Cal.com booker directly
 * on our own site as a popup and listen for the free `bookingSuccessful` embed
 * event. When a booking completes — and, for paid events, only AFTER the Stripe
 * payment has gone through — we redirect the client to the intake form
 * (client-forms.html), forwarding the booking uid + attendee name/email so the
 * form can prefill and link the submission to the booking.
 *
 * Usage: window.H2ECal.book(calLinkOrFullUrl)  -> opens the popup for that event.
 *
 * The Supabase Cal webhook still records every booking independently, so this
 * is purely about guiding the client into the intake form.
 */
(function () {
  // --- Standard Cal.com embed loader (queues calls until embed.js loads) ---
  (function (C, A, L) {
    var p = function (a, ar) { a.q.push(ar); };
    var d = C.document;
    C.Cal = C.Cal || function () {
      var cal = C.Cal;
      var ar = arguments;
      if (!cal.loaded) { cal.ns = {}; cal.q = cal.q || []; d.head.appendChild(d.createElement('script')).src = A; cal.loaded = true; }
      if (ar[0] === L) {
        var api = function () { p(api, arguments); };
        var namespace = ar[1];
        api.q = api.q || [];
        if (typeof namespace === 'string') { cal.ns[namespace] = cal.ns[namespace] || api; p(cal.ns[namespace], ar); p(cal, ['initNamespace', namespace]); }
        else p(cal, ar);
        return;
      }
      p(cal, ar);
    };
  })(window, 'https://app.cal.com/embed/embed.js', 'init');

  window.Cal('init', { origin: 'https://cal.com' });

  // Turn a stored cal_link (full URL or slug) into an embed calLink slug.
  function toSlug(link) {
    if (!link) return '';
    return String(link)
      .trim()
      .replace(/^https?:\/\/(www\.)?cal\.com\//i, '')
      .replace(/^\/+/, '')
      .replace(/[?#].*$/, '')
      .replace(/\/+$/, '');
  }

  // Best-effort extraction of a value from the (version-dependent) booking payload.
  function firstDefined() {
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i] !== undefined && arguments[i] !== null && arguments[i] !== '') return arguments[i];
    }
    return undefined;
  }

  function buildRedirect(detail) {
    var data = (detail && detail.data) || {};
    var booking = firstDefined(data.booking, data.confirmedBooking, data) || {};
    var attendee = (booking.attendees && booking.attendees[0]) ||
      (data.attendees && data.attendees[0]) || {};
    var evt = firstDefined(data.eventType, booking.eventType) || {};

    var params = new URLSearchParams();
    var name = firstDefined(attendee.name, data.name, booking.name);
    var email = firstDefined(attendee.email, data.email, booking.email);
    var uid = firstDefined(booking.uid, data.uid);
    var slug = firstDefined(evt.slug, data.eventTypeSlug);
    if (name) params.set('name', name);
    if (email) params.set('email', email);
    if (uid) params.set('uid', uid);
    if (slug) params.set('event_type', slug);
    var qs = params.toString();
    return 'client-forms.html' + (qs ? '?' + qs : '');
  }

  // Free 15-minute consultation is intentionally form-free; everything else
  // leads to the intake form. Slugs are matched loosely against the booked event.
  var NO_FORM_SLUGS = ['15-minute-consultation'];

  function needsForm(detail) {
    var data = (detail && detail.data) || {};
    var evt = firstDefined(data.eventType, (data.booking || {}).eventType) || {};
    var slug = toSlug(firstDefined(evt.slug, data.eventTypeSlug, '') || '');
    for (var i = 0; i < NO_FORM_SLUGS.length; i++) {
      if (slug && slug.indexOf(NO_FORM_SLUGS[i]) !== -1) return false;
    }
    return true;
  }

  // For PAID events, Cal.com fires `bookingSuccessful` the instant the (still
  // unpaid) booking is created — BEFORE the Stripe payment step — with
  // status "PENDING", paid=false, paymentRequired=true. If we redirect then, the
  // client is pulled off the payment page and never pays. So we wait: Cal.com
  // fires `bookingSuccessful` again on the post-payment success page (paid=true,
  // paymentRequired no longer pending), and that is when we redirect. Free
  // bookings fire once with no pending payment, so they redirect immediately.
  function paymentPending(detail) {
    var data = (detail && detail.data) || {};
    var booking = firstDefined(data.booking, data.confirmedBooking, data) || {};
    var required = booking.paymentRequired === true || data.paymentRequired === true;
    var paid = booking.paid === true || data.paid === true;
    return required && !paid;
  }

  window.Cal('on', {
    action: 'bookingSuccessful',
    callback: function (e) {
      var detail = e && e.detail;
      try {
        if (!needsForm(detail)) return;   // e.g. free intro consultation: no paperwork
        if (paymentPending(detail)) return; // wait until Stripe payment completes
        window.location.href = buildRedirect(detail);
      } catch (err) {
        window.location.href = 'client-forms.html';
      }
    },
  });

  window.H2ECal = {
    book: function (calLinkOrUrl, config) {
      var slug = toSlug(calLinkOrUrl);
      if (!slug) return false;
      window.Cal('modal', { calLink: slug, config: config || { layout: 'month_view' } });
      return true;
    },
    toSlug: toSlug,
  };
})();
