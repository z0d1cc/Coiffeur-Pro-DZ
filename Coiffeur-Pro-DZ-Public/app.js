/*!
 * Coiffeur Pro DZ — app.js (sales demo)
 * Customer booking UI only.
 *
 * All booking rules, validation, pricing and storage live in booking-core.js.
 * This file never builds markup from strings: every dynamic value is inserted
 * with textContent or a DOM node, so customer data can never execute as HTML.
 */
(function () {
  "use strict";

  const Core = window.BookingCore;
  if (!Core) {
    if (window.console) window.console.error("[Coiffeur Pro DZ] booking-core.js is missing.");
    return;
  }

  const CONFIG = Core.CONFIG;
  const SERVICES = Core.SERVICES;
  const BARBERS = Core.BARBERS;
  const BookingError = Core.BookingError;
  const buildSlots = Core.buildSlots;
  const formatShortDate = Core.formatShortDate;
  const formatLongDate = Core.formatLongDate;
  const todayKey = Core.todayKey;
  const currentMinutes = Core.currentMinutes;
  const getAvailableDateKeys = Core.getAvailableDateKeys;
  const normalizePhone = Core.normalizePhone;
  const isValidPhone = Core.isValidPhone;
  const validateName = Core.validateName;
  const toMinutes = Core.toMinutes;
  const minutesToTime = Core.minutesToTime;

  /* ============================================================
     Environment
     ============================================================ */

  const PAGE = document.body.dataset.page || "booking";

  // All customer bookings in this build are DEMO bookings. They are written to
  // a separate namespace through demo-core.js, never to the Phase 0 store.
  const baseStorage = Core.createLocalStorageAdapter(window);
  const Demo = window.DemoCore || null;
  const demoStore = Demo ? Demo.createDemoStore({ storage: baseStorage }) : null;
  const storageAvailable = Boolean(demoStore && demoStore.isAvailable);
  const dataService = storageAvailable
    ? demoStore.engine
    : Core.createDataService({ storage: null });

  const state = {
    services: SERVICES.slice(),
    selectedServiceId: SERVICES[0].id,
    selectedBarberId: BARBERS[0].id,
    selectedDate: "",
    selectedTime: null
  };

  const touched = { name: false, phone: false };
  let bookingRenderToken = 0;

  // Set when the browser refuses to read the booking store. From that point on
  // we stop offering availability and refuse new bookings instead of writing
  // over data we could not read.
  let storageReadBlocked = false;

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

    const children = Array.prototype.slice.call(arguments, 2).flat(Infinity);
    children.forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    });

    return node;
  }

  function icon(name) {
    return el("i", { "data-lucide": name });
  }

  function setText(node, value) {
    if (!node) return;
    node.textContent = value === null || value === undefined ? "—" : String(value);
  }

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === "function") {
      window.lucide.createIcons();
    }
  }

  function prefersReducedMotion() {
    return Boolean(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  const els = {
    openStatus: byId("openStatus"),
    openStatusText: byId("openStatusText"),
    heroTodayLabel: byId("heroTodayLabel"),
    storageNotice: byId("storageNotice"),

    bookingForm: byId("bookingForm"),
    bookingPanel: byId("bookingPanel"),
    summaryCard: byId("summaryCard"),
    servicesGrid: byId("servicesGrid"),
    barbersGrid: byId("barbersGrid"),
    barberStepSub: byId("barberStepSub"),
    dateTabs: byId("dateTabs"),
    slotsGrid: byId("slotsGrid"),
    slotHint: byId("slotHint"),
    clientName: byId("clientName"),
    phone: byId("phone"),
    nameError: byId("nameError"),
    phoneError: byId("phoneError"),
    formNotice: byId("formNotice"),
    confirmBtn: byId("confirmBtn"),
    summaryService: byId("summaryService"),
    summaryBarber: byId("summaryBarber"),
    summaryDate: byId("summaryDate"),
    summaryTime: byId("summaryTime"),
    summaryPrice: byId("summaryPrice"),

    successWrap: byId("successWrap"),
    successTitle: byId("successTitle"),
    successTicketId: byId("successTicketId"),
    successName: byId("successName"),
    successService: byId("successService"),
    successBarber: byId("successBarber"),
    successDateTime: byId("successDateTime"),
    successPrice: byId("successPrice"),
    newBookingBtn: byId("newBookingBtn"),

    lookupForm: byId("lookupForm"),
    lookupTicket: byId("lookupTicket"),
    lookupPhone: byId("lookupPhone"),
    lookupResult: byId("lookupResult"),

    successDuration: byId("successDuration"),
    progressSteps: document.querySelectorAll("[data-progress-step]")
  };

  /* ============================================================
     Dates and selection helpers
     ============================================================ */

  function getAvailableDates() {
    return getAvailableDateKeys().map(function (key, offset) {
      return { key: key, offset: offset };
    });
  }

  function ensureValidDates() {
    const keys = getAvailableDateKeys();

    if (keys.indexOf(state.selectedDate) === -1) {
      state.selectedDate = keys[0];
      state.selectedTime = null;
    }
  }

  function getSelectedService() {
    return state.services.find(function (service) {
      return service.id === state.selectedServiceId;
    }) || state.services[0] || null;
  }

  /* ============================================================
     Booking rendering
     ============================================================ */

  function renderServices() {
    if (!els.servicesGrid) return;

    els.servicesGrid.replaceChildren();

    state.services.forEach(function (service) {
      const selected = service.id === state.selectedServiceId;

      const card = el("button", {
        type: "button",
        className: "service-card" + (selected ? " is-selected" : ""),
        "data-service-id": service.id,
        "aria-pressed": selected ? "true" : "false"
      },
        el("span", { className: "service-check" }, icon("check")),
        el("span", { className: "service-icon" }, icon(service.icon)),
        el("span", { className: "service-name" }, service.name),
        el("span", { className: "service-ar" }, service.ar),
        el("span", { className: "service-meta" },
          el("span", { className: "duration" }, service.duration + " min"),
          el("span", { className: "price" }, service.price + " DA")
        )
      );

      els.servicesGrid.append(card);
    });
  }

  async function renderBarbers() {
    if (!els.barbersGrid) return;

    let availability = [];
    try {
      availability = await dataService.getBarberAvailability(
        state.selectedDate,
        state.selectedServiceId
      );
    } catch (error) {
      handleStorageReadError(error);
    }

    els.barbersGrid.replaceChildren();

    BARBERS.forEach(function (barber) {
      const info = availability.find(function (entry) {
        return entry.barberId === barber.id;
      }) || { availableCount: 0, fullyBooked: false };

      const selected = barber.id === state.selectedBarberId;
      const label = storageReadBlocked
        ? "غير متاح"
        : info.fullyBooked
          ? "محجوز بالكامل"
          : info.availableCount + " وقت متاح";

      const card = el("button", {
        type: "button",
        className: "barber-card" + (selected ? " is-selected" : ""),
        "data-barber-id": barber.id,
        "aria-pressed": selected ? "true" : "false"
      },
        el("span", { className: "barber-avatar" }, barber.initial),
        el("span", { className: "barber-name" }, barber.name),
        el("span", {
          className: "barber-availability" + (info.fullyBooked ? " is-busy" : "")
        }, label)
      );

      els.barbersGrid.append(card);
    });
  }

  function renderDateTabs() {
    if (!els.dateTabs) return;

    els.dateTabs.replaceChildren();

    getAvailableDates().forEach(function (date) {
      const selected = date.key === state.selectedDate;

      const tab = el("button", {
        type: "button",
        className: "date-tab" + (selected ? " is-selected" : ""),
        "data-date": date.key,
        "aria-pressed": selected ? "true" : "false"
      },
        el("strong", null, date.offset === 0 ? "اليوم" : "غداً"),
        el("small", null, formatShortDate(date.key, date.offset))
      );

      els.dateTabs.append(tab);
    });
  }

  async function renderSlots() {
    if (!els.slotsGrid) return;

    const service = getSelectedService();
    if (!service) return;

    if (!storageAvailable) {
      els.slotsGrid.replaceChildren();
      if (els.slotHint) {
        els.slotHint.textContent = "تعذر الوصول إلى تخزين هذا المتصفح، لذلك لا يمكن عرض الأوقات أو الحجز.";
        els.slotHint.classList.add("is-error");
      }
      return;
    }

    let takenSlots = [];
    try {
      takenSlots = await dataService.getTakenSlots(state.selectedDate, state.selectedBarberId);
    } catch (error) {
      handleStorageReadError(error);
      state.selectedTime = null;
      els.slotsGrid.replaceChildren();
      if (els.slotHint) {
        els.slotHint.textContent = "تعذر قراءة الحجوزات المحفوظة، لذلك لا يمكن عرض الأوقات الآمنة.";
        els.slotHint.classList.add("is-error");
      }
      return;
    }

    const slots = buildSlots({
      date: state.selectedDate,
      todayKey: todayKey(),
      nowMinutes: currentMinutes(),
      duration: service.duration,
      taken: takenSlots
    });

    if (
      state.selectedTime &&
      !slots.some(function (slot) {
        return slot.time === state.selectedTime && slot.status === "available";
      })
    ) {
      state.selectedTime = null;
    }

    const statusLabels = { available: "متاح", past: "انتهى", booked: "محجوز" };

    els.slotsGrid.replaceChildren();

    slots.forEach(function (slot) {
      const selected = slot.time === state.selectedTime;
      const disabled = slot.status !== "available";

      const button = el("button", {
        type: "button",
        className: "slot-btn" + (selected ? " is-selected" : ""),
        "data-time": slot.time,
        "aria-pressed": selected ? "true" : "false",
        disabled: disabled,
        title: statusLabels[slot.status]
      },
        el("span", null, slot.time),
        el("small", null, statusLabels[slot.status])
      );

      els.slotsGrid.append(button);
    });

    if (!els.slotHint) return;

    els.slotHint.classList.remove("is-error");

    const available = slots.filter(function (slot) {
      return slot.status === "available";
    }).length;

    if (available === 0) {
      els.slotHint.textContent = "لا توجد أوقات متاحة لهذا اليوم. جرّب الغد أو خدمة أقصر.";
      els.slotHint.classList.add("is-error");
    } else if (service.duration > CONFIG.slotStep) {
      els.slotHint.textContent = "الخدمة تحتاج " + service.duration + " دقيقة؛ الأوقات التي لا تتسع لها غير متاحة.";
    } else {
      els.slotHint.textContent = "الأوقات الماضية والمحجوزة للحلاق المختار تظهر مشطوبة.";
    }
  }

  /** Visual progress indicator (1 service, 2 barber, 3 date/time, 4 details). */
  function renderProgress() {
    if (!els.progressSteps || !els.progressSteps.length) return;

    const current = state.selectedTime ? 4 : 3;

    els.progressSteps.forEach(function (step) {
      const index = Number(step.dataset.progressStep);
      step.classList.toggle("is-done", index < current);
      step.classList.toggle("is-current", index === current);
      if (index === current) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
    });
  }

  function renderSummary() {
    const service = getSelectedService();
    const barber = Core.getBarber(state.selectedBarberId);
    const dateEntry = getAvailableDates().find(function (date) {
      return date.key === state.selectedDate;
    });

    setText(els.summaryService, service ? service.name : "—");
    setText(els.summaryBarber, barber ? barber.name : "—");
    setText(els.summaryDate, dateEntry ? formatShortDate(dateEntry.key, dateEntry.offset) : "—");
    setText(els.summaryTime, state.selectedTime || "—");
    setText(els.summaryPrice, service ? service.price + " DA" : "— DA");
  }

  function readClientValues() {
    const rawName = els.clientName ? els.clientName.value : "";
    const phone = els.phone ? normalizePhone(els.phone.value) : "";
    const nameCheck = validateName(rawName);

    return {
      name: rawName.trim(),
      phone: phone,
      nameCheck: nameCheck,
      nameValid: nameCheck.ok,
      phoneValid: isValidPhone(phone)
    };
  }

  function isBookingReady() {
    if (!storageAvailable || storageReadBlocked) return false;

    const values = readClientValues();
    return Boolean(
      state.selectedServiceId &&
      state.selectedBarberId &&
      state.selectedDate &&
      state.selectedTime &&
      values.nameValid &&
      values.phoneValid
    );
  }

  function renderValidation() {
    const values = readClientValues();
    const nameInvalid = touched.name && !values.nameValid;
    const phoneInvalid = touched.phone && !values.phoneValid;

    if (els.nameError) {
      els.nameError.textContent = nameInvalid
        ? (values.nameCheck.message || "أدخل اسمك الأول.")
        : "";
    }
    if (els.phoneError) {
      els.phoneError.textContent = phoneInvalid
        ? "أدخل رقم هاتف جزائري صالح من 10 أرقام."
        : "";
    }

    if (els.clientName) els.clientName.setAttribute("aria-invalid", String(nameInvalid));
    if (els.phone) els.phone.setAttribute("aria-invalid", String(phoneInvalid));

    if (els.confirmBtn) els.confirmBtn.disabled = !isBookingReady();
  }

  async function renderBooking() {
    const token = ++bookingRenderToken;
    ensureValidDates();

    if (state.services.length === 0) {
      state.services = await dataService.getServices();
    }

    if (token !== bookingRenderToken) return;

    renderServices();
    renderDateTabs();

    if (els.barberStepSub) {
      els.barberStepSub.textContent = state.selectedDate === todayKey() ? "متاحون اليوم" : "متاحون غداً";
    }

    await renderBarbers();
    if (token !== bookingRenderToken) return;

    await renderSlots();
    if (token !== bookingRenderToken) return;

    renderSummary();
    renderValidation();
    renderProgress();
    refreshIcons();
  }

  /* ============================================================
     Booking actions
     ============================================================ */

  function showStorageNotice(message) {
    if (!els.storageNotice) return;
    els.storageNotice.hidden = false;
    els.storageNotice.textContent = message;
  }

  /**
   * A read failure means the store may still hold real bookings that we cannot
   * see. Disable new bookings rather than writing over them, and say so.
   */
  function handleStorageReadError(error) {
    storageReadBlocked = true;

    const message = error instanceof BookingError
      ? error.message
      : "تعذر قراءة الحجوزات المحفوظة على هذا الجهاز. أعد تحميل الصفحة ثم حاول مرة أخرى.";

    showStorageNotice(message);
    if (els.formNotice) els.formNotice.textContent = message;
    if (els.confirmBtn) els.confirmBtn.disabled = true;
  }

  function showSuccessTicket(booking) {
    const barber = Core.getBarber(booking.barberId);

    setText(els.successTicketId, booking.ticketId);
    setText(els.successName, booking.clientName);
    setText(els.successService, booking.service);
    setText(els.successBarber, barber ? barber.name : booking.barberId);
    setText(els.successDateTime, formatLongDate(booking.date) + " · " + booking.time);
    setText(els.successDuration, booking.duration + " min");
    setText(els.successPrice, booking.price + " DA");

    if (els.bookingPanel) els.bookingPanel.hidden = true;
    if (els.summaryCard) els.summaryCard.hidden = true;
    if (els.successWrap) els.successWrap.hidden = false;

    refreshIcons();

    // Move focus so screen-reader users hear the confirmation.
    if (els.successTitle) {
      els.successTitle.setAttribute("tabindex", "-1");
      try {
        els.successTitle.focus({ preventScroll: true });
      } catch (_error) {
        els.successTitle.focus();
      }
    }

    if (els.successWrap) {
      els.successWrap.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center"
      });
    }
  }

  async function handleBookingSubmit(event) {
    event.preventDefault();
    if (!els.bookingForm || !els.confirmBtn) return;

    touched.name = true;
    touched.phone = true;
    renderValidation();

    if (!isBookingReady()) return;

    const buttonLabel = els.confirmBtn.querySelector("span");
    els.confirmBtn.disabled = true;
    if (buttonLabel) buttonLabel.textContent = "جارٍ التأكيد…";
    if (els.formNotice) els.formNotice.textContent = "";

    try {
      const booking = await dataService.createBooking({
        clientName: els.clientName.value,
        phone: els.phone.value,
        serviceId: state.selectedServiceId,
        barberId: state.selectedBarberId,
        date: state.selectedDate,
        time: state.selectedTime
      });

      showSuccessTicket(booking);
    } catch (error) {
      const message = error instanceof BookingError
        ? error.message
        : "تعذر تأكيد الحجز. حاول مرة أخرى.";

      if (els.formNotice) els.formNotice.textContent = message;

      if (error && (error.code === "STORAGE_UNAVAILABLE" ||
        error.code === "STORAGE_WRITE_FAILED" ||
        error.code === "STORAGE_READ_FAILED")) {
        showStorageNotice(message);
      }

      // The failure may have been caused by another tab taking the slot, so
      // refresh the barber counts and the summary as well as the slot grid.
      await renderBarbers();
      await renderSlots();
      renderSummary();
      renderValidation();
      refreshIcons();
    } finally {
      if (buttonLabel) buttonLabel.textContent = "تأكيد الحجز";
      renderValidation();
    }
  }

  async function resetBooking() {
    state.selectedServiceId = SERVICES[0].id;
    state.selectedBarberId = BARBERS[0].id;
    state.selectedTime = null;
    state.selectedDate = getAvailableDates()[0].key;
    touched.name = false;
    touched.phone = false;

    if (els.bookingForm) els.bookingForm.reset();
    if (els.formNotice) els.formNotice.textContent = "";
    if (els.lookupResult) els.lookupResult.replaceChildren();
    if (els.lookupTicket) els.lookupTicket.value = "";
    if (els.lookupPhone) els.lookupPhone.value = "";
    if (els.successWrap) els.successWrap.hidden = true;
    if (els.bookingPanel) els.bookingPanel.hidden = false;
    if (els.summaryCard) els.summaryCard.hidden = false;

    await renderBooking();

    if (els.bookingPanel) {
      els.bookingPanel.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start"
      });
    }
  }

  /* ============================================================
     Booking lookup (ticket ID + phone are both required)
     ============================================================ */

  function renderFoundBooking(booking) {
    if (!els.lookupResult) return;

    const barber = Core.getBarber(booking.barberId);

    function item(label, value, ltr) {
      return el("div", null,
        el("small", null, label),
        el("strong", ltr ? { dir: "ltr" } : null, value)
      );
    }

    const article = el("article", { className: "lookup-booking" },
      el("div", { className: "lookup-booking-head" },
        el("strong", { dir: "ltr" }, booking.ticketId),
        el("span", null, "حجز مؤكد")
      ),
      el("div", { className: "lookup-booking-grid" },
        item("الاسم", booking.clientName),
        item("الهاتف", booking.phone, true),
        item("الخدمة", booking.service),
        item("الحلاق", barber ? barber.name : booking.barberId),
        item("التاريخ", formatLongDate(booking.date)),
        item("الوقت", booking.time, true),
        item("الإجمالي", booking.price + " DA", true)
      )
    );

    els.lookupResult.replaceChildren(article);
  }

  async function handleLookupSubmit(event) {
    event.preventDefault();
    if (!els.lookupTicket || !els.lookupPhone || !els.lookupResult) return;

    const ticketId = els.lookupTicket.value.trim();
    const phone = els.lookupPhone.value.trim();

    els.lookupResult.replaceChildren();

    if (!ticketId || !phone) {
      els.lookupResult.append(
        el("p", { className: "lookup-empty" }, "أدخل رقم التذكرة ورقم الهاتف معاً.")
      );
      return;
    }

    let booking = null;
    try {
      booking = await dataService.findBooking({ ticketId: ticketId, phone: phone });
    } catch (error) {
      handleStorageReadError(error);
      els.lookupResult.append(
        el("p", { className: "lookup-empty" }, "تعذر قراءة الحجوزات المحفوظة على هذا الجهاز. أعد تحميل الصفحة ثم حاول مرة أخرى.")
      );
      return;
    }

    if (!booking) {
      // Deliberately generic: never confirm whether a ticket exists.
      els.lookupResult.append(
        el("p", { className: "lookup-empty" }, "لم نعثر على حجز مطابق. تحقق من رقم التذكرة ورقم الهاتف.")
      );
      return;
    }

    renderFoundBooking(booking);
  }

  /* ============================================================
     Header status and event wiring
     ============================================================ */

  function updateOpenStatus() {
    if (!els.openStatus || !els.openStatusText) return;

    const openState = Core.getOpenState();
    const isOpen = openState.isOpen;

    els.openStatusText.textContent = isOpen ? "Open · 09:00–21:00" : "Closed · Opens at 09:00";
    els.openStatus.classList.toggle("is-closed", !isOpen);
    els.openStatus.classList.toggle("is-open", isOpen);
    els.openStatus.classList.remove("is-loading");
    els.openStatus.setAttribute(
      "aria-label",
      isOpen ? "مفتوح من 09:00 إلى 21:00" : "مغلق، يفتح الساعة 09:00"
    );
  }

  function attachBookingEvents() {
    if (els.servicesGrid) {
      els.servicesGrid.addEventListener("click", async function (event) {
        const button = event.target.closest("[data-service-id]");
        if (!button) return;

        state.selectedServiceId = button.dataset.serviceId;
        state.selectedTime = null;
        if (els.formNotice) els.formNotice.textContent = "";
        await renderBooking();
      });
    }

    if (els.barbersGrid) {
      els.barbersGrid.addEventListener("click", async function (event) {
        const button = event.target.closest("[data-barber-id]");
        if (!button) return;

        state.selectedBarberId = button.dataset.barberId;
        state.selectedTime = null;
        if (els.formNotice) els.formNotice.textContent = "";
        await renderBooking();
      });
    }

    if (els.dateTabs) {
      els.dateTabs.addEventListener("click", async function (event) {
        const button = event.target.closest("[data-date]");
        if (!button) return;

        state.selectedDate = button.dataset.date;
        state.selectedTime = null;
        if (els.formNotice) els.formNotice.textContent = "";
        await renderBooking();
      });
    }

    if (els.slotsGrid) {
      els.slotsGrid.addEventListener("click", async function (event) {
        const button = event.target.closest("[data-time]");
        if (!button || button.disabled) return;

        state.selectedTime = button.dataset.time;
        if (els.formNotice) els.formNotice.textContent = "";

        // Await the slot re-render: it may clear a selection that is no longer
        // available, and the summary must not show a stale time.
        await renderSlots();    renderSummary();
    renderValidation();
    renderProgress();
    refreshIcons();
      });
    }

    if (els.clientName) {
      els.clientName.addEventListener("input", function () {
        touched.name = true;
        renderValidation();
      });
      els.clientName.addEventListener("blur", function () {
        touched.name = true;
        renderValidation();
      });
    }

    if (els.phone) {
      els.phone.addEventListener("input", function () {
        touched.phone = true;
        renderValidation();
      });
      els.phone.addEventListener("blur", function () {
        touched.phone = true;
        renderValidation();
      });
    }

    if (els.bookingForm) {
      els.bookingForm.addEventListener("submit", handleBookingSubmit);
    }

    if (els.newBookingBtn) {
      els.newBookingBtn.addEventListener("click", resetBooking);
    }

    if (els.lookupForm) {
      els.lookupForm.addEventListener("submit", handleLookupSubmit);
    }
  }

  /* ============================================================
     Decorative floating objects — subtle cursor parallax
     ============================================================ */

  function initFloatingObjects() {
    const objects = document.querySelectorAll(".float-obj");
    if (!objects.length) return;

    const root = document.documentElement;
    const finePointer = window.matchMedia ? window.matchMedia("(pointer: fine)") : null;
    const reduceMotion = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;

    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let frame = 0;

    function canParallax() {
      return Boolean(
        finePointer &&
        finePointer.matches &&
        !(reduceMotion && reduceMotion.matches) &&
        window.innerWidth > 900
      );
    }

    function paint() {
      frame = 0;
      currentX += (targetX - currentX) * 0.075;
      currentY += (targetY - currentY) * 0.075;

      if (Math.abs(targetX - currentX) < 0.0005 && Math.abs(targetY - currentY) < 0.0005) {
        currentX = targetX;
        currentY = targetY;
      }

      root.style.setProperty("--pointer-x", currentX.toFixed(4));
      root.style.setProperty("--pointer-y", currentY.toFixed(4));

      if (currentX !== targetX || currentY !== targetY) {
        frame = window.requestAnimationFrame(paint);
      }
    }

    function queuePaint() {
      if (!frame) frame = window.requestAnimationFrame(paint);
    }

    function onPointerMove(event) {
      if (!canParallax()) return;
      targetX = (event.clientX / window.innerWidth) * 2 - 1;
      targetY = (event.clientY / window.innerHeight) * 2 - 1;
      queuePaint();
    }

    function reset() {
      targetX = 0;
      targetY = 0;
      queuePaint();
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", reset, { passive: true });
    window.addEventListener("blur", reset);

    if (finePointer && typeof finePointer.addEventListener === "function") {
      finePointer.addEventListener("change", function () {
        if (!canParallax()) reset();
      });
    }

    if (reduceMotion && typeof reduceMotion.addEventListener === "function") {
      reduceMotion.addEventListener("change", function () {
        if (reduceMotion.matches) reset();
      });
    }
  }

  /* ============================================================
     Boot
     ============================================================ */

  function init() {
    if (PAGE !== "booking") return;

    refreshIcons();
    updateOpenStatus();
    window.setInterval(updateOpenStatus, 60000);
    initFloatingObjects();
    ensureValidDates();

    if (!storageAvailable) {
      showStorageNotice(
        "تنبيه: تخزين هذا المتصفح غير متاح (قد تكون في وضع التصفح الخاص أو أن التخزين محظور). " +
        "لن يُحفظ الحجز التجريبي، لذلك تم تعطيل زر التأكيد. افتح الموقع في نافذة عادية واسمح بالتخزين."
      );
    }

    if (els.heroTodayLabel) {
      const dates = getAvailableDates();
      els.heroTodayLabel.textContent = formatShortDate(dates[0].key, 0);
    }

    attachBookingEvents();
    renderBooking();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
