/*!
 * Coiffeur Pro DZ — demo.js
 * Browser UI for the sales demo: dashboard rendering, filters, status updates,
 * reset, schedule and the contact CTA. All data is fictional and local.
 *
 * No HTML is built from strings: every value is inserted as text or as a DOM
 * node, so customer names can never execute as markup.
 */
(function () {
  "use strict";

  const Core = window.BookingCore;
  const Demo = window.DemoCore;
  if (!Core || !Demo) {
    if (window.console) window.console.error("[Coiffeur Pro DZ] demo.js requires booking-core.js and demo-core.js");
    return;
  }

  const PAGE = document.body.dataset.page;
  const STATUS_LABELS = Demo.STATUS_LABELS;

  const storage = Core.createLocalStorageAdapter(window);
  const store = Demo.createDemoStore({ storage: storage });

  const state = {
    scope: "all",
    barberId: "all",
    status: "all",
    query: "",
    scheduleDate: Core.todayKey(),
    viewTicket: null
  };

  let bookings = [];
  let searchTimer = 0;

  /* ============================================================
     DOM helpers
     ============================================================ */

  function byId(id) {
    return document.getElementById(id);
  }

  function el(tag, attrs) {
    const node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        const value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === "className") node.className = value;
        else node.setAttribute(key, value === true ? "" : String(value));
      });
    }

    Array.prototype.slice.call(arguments, 2).flat(Infinity).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });

    return node;
  }

  function icon(name) {
    return el("i", { "data-lucide": name });
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function formatDate(key) {
    const today = Core.todayKey();
    if (key === today) return "اليوم · " + Core.formatShortDate(key, 0).replace("اليوم · ", "");
    if (key === Core.addDaysToKey(today, 1)) return "غداً · " + Core.formatShortDate(key, 1).replace("غداً · ", "");
    return Core.formatLongDate(key);
  }

  function barberName(id) {
    const barber = Core.getBarber(id);
    return barber ? barber.name : id;
  }

  /* ============================================================
     Toast / error banner
     ============================================================ */

  let toastTimer = 0;

  function showToast(message, tone) {
    const toast = byId("demoToast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.remove("is-error", "is-success");
    toast.classList.add(tone === "error" ? "is-error" : "is-success");
    toast.hidden = false;

    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      toast.hidden = true;
    }, 3600);
  }

  function showDemoError(message) {
    const banner = byId("demoError");
    if (!banner) return;
    banner.hidden = false;
    banner.textContent = message;
  }

  /* ============================================================
     Statistics
     ============================================================ */

  function renderStats(list) {
    const container = byId("demoStats");
    if (!container) return;

    const stats = Demo.buildStats(list, new Date());
    const cards = [
      { key: "today", label: "مواعيد اليوم", value: stats.todayCount, icon: "calendar-days", tone: "" },
      { key: "total", label: "إجمالي الحجوزات", value: stats.total, icon: "ticket", tone: "" },
      { key: "completed", label: "مكتملة", value: stats.completed, icon: "check-check", tone: "is-success" },
      { key: "upcoming", label: "قادمة", value: stats.upcoming, icon: "clock-3", tone: "is-blue" },
      { key: "barbers", label: "حلاقون متاحون", value: stats.availableBarbers, icon: "users", tone: "" },
      { key: "revenue", label: "إيراد تجريبي", value: stats.revenue + " DA", icon: "wallet", tone: "is-brass" }
    ];

    container.replaceChildren();

    cards.forEach(function (card) {
      container.append(el("article", { className: "stat-card " + card.tone },
        el("span", { className: "stat-icon" }, icon(card.icon)),
        el("div", { className: "stat-copy" },
          el("small", null, card.label),
          el("strong", { dir: card.key === "revenue" || card.key === "total" || card.key === "today" ? "ltr" : null }, card.value)
        )
      ));
    });
  }

  /* ============================================================
     Appointment list
     ============================================================ */

  function statusPill(status) {
    return el("span", { className: "status-pill status-pill--" + status }, STATUS_LABELS[status] || status);
  }

  function appointmentRow(booking) {
    const actions = el("div", { className: "appt-actions" },
      el("button", {
        type: "button",
        className: "icon-btn",
        "data-action": "view",
        "data-ticket": booking.ticketId,
        "aria-label": "عرض تفاصيل الحجز " + booking.ticketId,
        title: "عرض"
      }, icon("eye")),
      booking.status === "confirmed"
        ? el("button", {
            type: "button",
            className: "icon-btn icon-btn--ok",
            "data-action": "complete",
            "data-ticket": booking.ticketId,
            "aria-label": "تعيين كمكتمل " + booking.ticketId,
            title: "مكتمل"
          }, icon("check"))
        : null,
      booking.status === "confirmed"
        ? el("button", {
            type: "button",
            className: "icon-btn icon-btn--danger",
            "data-action": "cancel",
            "data-ticket": booking.ticketId,
            "aria-label": "إلغاء الحجز " + booking.ticketId,
            title: "إلغاء"
          }, icon("x"))
        : null
    );

    return el("article", { className: "appt-row appt-row--" + booking.status },
      el("div", { className: "appt-customer" },
        el("strong", null, booking.clientName),
        el("small", { dir: "ltr" }, booking.phone)
      ),
      el("div", { className: "appt-service" },
        el("span", null, booking.service),
        el("small", null, barberName(booking.barberId) + " · " + booking.duration + " min")
      ),
      el("div", { className: "appt-when" },
        el("strong", null, formatDate(booking.date)),
        el("small", { dir: "ltr" }, booking.time)
      ),
      el("div", { className: "appt-price" },
        el("strong", { dir: "ltr" }, booking.price + " DA"),
        el("small", { dir: "ltr" }, booking.ticketId)
      ),
      el("div", { className: "appt-status" }, statusPill(booking.status)),
      actions
    );
  }

  function renderAppointments() {
    const list = byId("apptList");
    const empty = byId("apptEmpty");
    if (!list) return;

    const filtered = Demo.filterBookings(bookings, {
      barberId: state.barberId,
      status: state.status,
      query: state.query,
      date: state.scope === "today" ? "today" : "all"
    }, new Date());

    list.replaceChildren();

    if (!filtered.length) {
      if (empty) empty.hidden = false;
      return;
    }
    if (empty) empty.hidden = true;

    filtered.forEach(function (booking) {
      list.append(appointmentRow(booking));
    });

    refreshIcons();
  }

  /* ============================================================
     Schedule
     ============================================================ */

  function renderScheduleTabs() {
    const tabs = byId("scheduleTabs");
    if (!tabs) return;

    const today = Core.todayKey();
    const days = [
      { key: today, label: "اليوم" },
      { key: Core.addDaysToKey(today, 1), label: "غداً" }
    ];

    tabs.replaceChildren();
    days.forEach(function (day) {
      const selected = day.key === state.scheduleDate;
      tabs.append(el("button", {
        type: "button",
        className: "date-tab" + (selected ? " is-selected" : ""),
        "data-schedule-date": day.key,
        "aria-pressed": selected ? "true" : "false"
      },
        el("strong", null, day.label),
        el("small", null, Core.formatShortDate(day.key, day.key === today ? 0 : 1))
      ));
    });
  }

  async function renderSchedule() {
    const grid = byId("scheduleGrid");
    if (!grid) return;

    renderScheduleTabs();

    let schedule = [];
    try {
      schedule = await store.schedule(state.scheduleDate);
    } catch (_error) {
      grid.replaceChildren(el("p", { className: "admin-empty" }, "تعذر تحميل الجدول التجريبي."));
      return;
    }

    grid.replaceChildren();

    schedule.forEach(function (barber) {
      const slots = barber.slots.map(function (slot) {
        return el("span", {
          className: "sched-slot sched-slot--" + slot.state,
          title: slot.time + " · " + (slot.state === "available" ? "متاح" : STATUS_LABELS[slot.state] || "منتهي")
        }, slot.time);
      });

      grid.append(el("section", { className: "sched-barber" },
        el("div", { className: "sched-head" },
          el("span", { className: "admin-avatar" }, barber.initial),
          el("div", null,
            el("strong", null, barber.name),
            el("small", null,
              barber.slots.filter(function (slot) { return slot.state === "available"; }).length + " وقت متاح")
          )
        ),
        el("div", { className: "sched-slots" }, slots)
      ));
    });

    refreshIcons();
  }

  /* ============================================================
     Dialogs
     ============================================================ */

  function openDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }

  function closeDialog(dialog) {
    if (!dialog) return;
    if (typeof dialog.close === "function") dialog.close();
    else dialog.removeAttribute("open");
  }

  function renderDetail(booking) {
    const body = byId("viewBody");
    if (!body || !booking) return;

    function row(label, value, ltr) {
      return el("div", { className: "detail-row" },
        el("span", null, label),
        el("strong", ltr ? { dir: "ltr" } : null, value)
      );
    }

    body.replaceChildren(
      el("div", { className: "detail-head" },
        el("strong", { dir: "ltr" }, booking.ticketId),
        statusPill(booking.status)
      ),
      row("الاسم", booking.clientName),
      row("الهاتف", booking.phone, true),
      row("الخدمة", booking.service + " · " + booking.duration + " min"),
      row("الحلاق", barberName(booking.barberId)),
      row("التاريخ", formatDate(booking.date)),
      row("الوقت", booking.time, true),
      row("الإجمالي", booking.price + " DA", true),
      el("p", { className: "detail-note" },
        "حجز تجريبي وهمي — لا يمثل موعداً حقيقياً ولا يُرسل أي إشعار."
      )
    );
  }

  function openDetail(ticketId) {
    const booking = bookings.find(function (item) { return item.ticketId === ticketId; });
    if (!booking) return;
    state.viewTicket = ticketId;
    renderDetail(booking);
    openDialog(byId("viewDialog"));
  }

  /* ============================================================
     Data actions
     ============================================================ */

  async function loadBookings() {
    try {
      bookings = await store.ensureSeeded();
      const error = byId("demoError");
      if (error) error.hidden = true;
    } catch (error) {
      bookings = [];
      showDemoError(
        "تعذر الوصول إلى بيانات العرض التجريبي. اسمح بالتخزين المحلي في هذا المتصفح ثم أعد تحميل الصفحة."
      );
    }

    renderStats(bookings);
    renderAppointments();
    renderSchedule();
  }

  async function changeStatus(ticketId, status) {
    try {
      await store.updateStatus(ticketId, status);
      bookings = await store.list();
      renderStats(bookings);
      renderAppointments();
      renderSchedule();
      showToast(status === "completed" ? "تم تعيين الموعد كمكتمل (تجريبي)." : "تم إلغاء الموعد (تجريبي).");
      if (state.viewTicket === ticketId) {
        const booking = bookings.find(function (item) { return item.ticketId === ticketId; });
        if (booking) renderDetail(booking);
      }
    } catch (_error) {
      showToast("تعذر تحديث حالة الموعد التجريبي. حاول مرة أخرى.", "error");
    }
  }

  async function resetDemo() {
    try {
      bookings = await store.reset();
      closeDialog(byId("resetDialog"));
      renderStats(bookings);
      renderAppointments();
      renderSchedule();
      showToast("تمت إعادة بيانات العرض التجريبي إلى حالتها الأصلية.");
    } catch (_error) {
      showToast("تعذر إعادة ضبط البيانات التجريبية. تحقق من تخزين المتصفح.", "error");
    }
  }

  /* ============================================================
     Wiring
     ============================================================ */

  function bindFilters() {
    const scope = byId("scopeTabs");
    if (scope) {
      scope.addEventListener("click", function (event) {
        const button = event.target.closest("[data-scope]");
        if (!button) return;
        state.scope = button.dataset.scope;
        scope.querySelectorAll("[data-scope]").forEach(function (item) {
          const active = item.dataset.scope === state.scope;
          item.classList.toggle("is-selected", active);
          item.setAttribute("aria-pressed", active ? "true" : "false");
        });
        renderAppointments();
      });
    }

    const barber = byId("filterBarber");
    if (barber) {
      barber.addEventListener("change", function () {
        state.barberId = barber.value;
        renderAppointments();
      });
    }

    const status = byId("filterStatus");
    if (status) {
      status.addEventListener("change", function () {
        state.status = status.value;
        renderAppointments();
      });
    }

    const search = byId("filterSearch");
    if (search) {
      search.addEventListener("input", function () {
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(function () {
          state.query = search.value;
          renderAppointments();
        }, 150);
      });
    }

    const list = byId("apptList");
    if (list) {
      list.addEventListener("click", function (event) {
        const button = event.target.closest("[data-action]");
        if (!button) return;
        const ticket = button.dataset.ticket;
        const action = button.dataset.action;

        if (action === "view") openDetail(ticket);
        if (action === "complete") changeStatus(ticket, "completed");
        if (action === "cancel") changeStatus(ticket, "cancelled");
      });
    }

    const scheduleTabs = byId("scheduleTabs");
    if (scheduleTabs) {
      scheduleTabs.addEventListener("click", function (event) {
        const button = event.target.closest("[data-schedule-date]");
        if (!button) return;
        state.scheduleDate = button.dataset.scheduleDate;
        renderSchedule();
      });
    }

    const resetBtn = byId("resetDemoBtn");
    if (resetBtn) {
      resetBtn.addEventListener("click", function () {
        openDialog(byId("resetDialog"));
      });
    }

    const resetConfirm = byId("resetConfirm");
    if (resetConfirm) resetConfirm.addEventListener("click", resetDemo);

    ["resetCancel", "resetClose", "viewClose"].forEach(function (id) {
      const button = byId(id);
      if (!button) return;
      button.addEventListener("click", function () {
        closeDialog(id === "viewClose" ? byId("viewDialog") : byId("resetDialog"));
      });
    });

    const viewDialog = byId("viewDialog");
    if (viewDialog) {
      viewDialog.addEventListener("close", function () {
        state.viewTicket = null;
      });
    }

    // Reset button on the public page as well.
    document.querySelectorAll("[data-demo-reset]").forEach(function (button) {
      button.addEventListener("click", function () {
        openDialog(byId("resetDialog"));
      });
    });
  }

  function bindContactLinks() {
    document.querySelectorAll("[data-contact-cta]").forEach(function (link) {
      link.setAttribute("href", Demo.CONFIG.contactUrl || "#contact");
    });
  }

  function bindDashboard() {
    bindFilters();
    loadBookings();

    // Same-browser tabs: keep the queue fresh after a booking is created.
    window.addEventListener("storage", function (event) {
      if (event.key === Demo.CONFIG.bookingsKey) loadBookings();
    });

    window.addEventListener("focus", function () {
      loadBookings();
    });

    const lastUpdated = byId("demoLastUpdated");
    if (lastUpdated) {
      lastUpdated.textContent = "تحديث محلي · " + new Date().toLocaleTimeString("ar-DZ", {
        hour: "2-digit",
        minute: "2-digit"
      });
    }
  }

  function init() {
    bindContactLinks();
    if (PAGE === "dashboard") bindDashboard();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
