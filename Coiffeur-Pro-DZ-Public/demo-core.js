/*!
 * Coiffeur Pro DZ — demo-core.js
 * Sales-demo domain layer.
 *
 * Everything here is FICTIONAL and local to the browser. It is deliberately
 * isolated from the Phase 0 booking store:
 *   production key : coiffeur-pro-dz.bookings.v1
 *   demo key       : coiffeur-pro-dz.demo.bookings.v1
 *
 * The demo reuses the booking engine for validation, pricing and slot rules so
 * there is only one set of business rules. No DOM access lives in this file;
 * demo.js renders it and tests exercise it in Node.
 *
 * Works in the browser (window.DemoCore) and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./booking-core.js"));
  } else {
    root.DemoCore = factory(root.BookingCore);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (Core) {
  "use strict";

  if (!Core) throw new Error("demo-core.js requires booking-core.js");

  const CONFIG = Object.freeze({
    // Separate namespace: demo operations can never touch real Phase 0 data.
    bookingsKey: "coiffeur-pro-dz.demo.bookings.v1",
    corruptPrefix: "coiffeur-pro-dz.demo.corrupt.",
    // Replace with a real link (WhatsApp, Instagram, phone…) when presenting.
    contactUrl: "",
    label: "نسخة تجريبية",
    seedVersion: 1
  });

  const STATUS_LABELS = Object.freeze({
    confirmed: "مؤكد",
    completed: "مكتمل",
    cancelled: "ملغى"
  });

  /* ============================================================
     Fictional customers — not real people, not real numbers
     ============================================================ */

  const CUSTOMERS = Object.freeze([
    { name: "سفيان مرابط", phone: "0550000101" },
    { name: "ياسين حمداوي", phone: "0550000102" },
    { name: "كريم بلقاسم", phone: "0550000103" },
    { name: "مهدي زروقي", phone: "0550000104" },
    { name: "عبد الرحمن تليلي", phone: "0550000105" },
    { name: "إسلام بن عمر", phone: "0550000106" },
    { name: "رياض عيساوي", phone: "0550000107" },
    { name: "وليد قاسمي", phone: "0550000108" },
    { name: "أنيس بوعلام", phone: "0550000109" }
  ].map(Object.freeze));

  function clampMinutes(value) {
    return Math.max(Core.CONFIG.openMinutes, Math.min(value, Core.CONFIG.closeMinutes));
  }

  function roundDown(minutes) {
    return Math.floor(minutes / Core.CONFIG.slotStep) * Core.CONFIG.slotStep;
  }

  function roundUp(minutes) {
    return Math.ceil(minutes / Core.CONFIG.slotStep) * Core.CONFIG.slotStep;
  }

  function makeRecord(index, options) {
    const service = Core.getService(options.serviceId);
    // Unique, human-readable sample references (BARB-DEMO01 …).
    const ticket = "BARB-DEMO" + String(index + 1).padStart(2, "0");

    return {
      ticketId: ticket,
      clientName: options.customer.name,
      phone: options.customer.phone,
      service: service.name,
      serviceId: service.id,
      barberId: options.barberId,
      date: options.date,
      time: options.time,
      duration: service.duration,
      price: service.price,
      status: options.status,
      createdAt: options.createdAt
    };
  }

  /**
   * Build a realistic dataset relative to `now`: completed appointments in the
   * past, confirmed ones later today (or tomorrow when the day is over), a
   * cancelled one, and a populated tomorrow. Times respect opening hours,
   * service durations and per-barber non-overlap.
   */
  function buildSeed(now) {
    const current = now instanceof Date ? now : new Date();
    const today = Core.todayKey(current);
    const tomorrow = Core.addDaysToKey(today, 1);
    const nowMinutes = Core.currentMinutes(current);
    const createdAt = current.toISOString();
    const records = [];
    let index = 0;

    function push(options) {
      records.push(makeRecord(index, Object.assign({ createdAt: createdAt }, options)));
      index += 1;
    }

    const todayPlan = [
      { barberId: "amine", serviceId: "skin-fade", customer: CUSTOMERS[0], minutes: -210, status: "completed" },
      { barberId: "youssef", serviceId: "pack-coupe-barbe", customer: CUSTOMERS[1], minutes: -150, status: "completed" },
      { barberId: "bilal", serviceId: "hair-styling", customer: CUSTOMERS[2], minutes: -90, status: "completed" },
      { barberId: "amine", serviceId: "barbe-contours", customer: CUSTOMERS[3], minutes: -30, status: "cancelled" },
      { barberId: "youssef", serviceId: "coupe-simple", customer: CUSTOMERS[4], minutes: 60, status: "confirmed" },
      { barberId: "bilal", serviceId: "soin-visage", customer: CUSTOMERS[5], minutes: 150, status: "confirmed" },
      { barberId: "amine", serviceId: "pack-coupe-barbe", customer: CUSTOMERS[6], minutes: 240, status: "confirmed" }
    ];

    todayPlan.forEach(function (plan) {
      const service = Core.getService(plan.serviceId);
      const raw = plan.minutes < 0
        ? roundDown(clampMinutes(nowMinutes + plan.minutes))
        : roundUp(clampMinutes(nowMinutes + plan.minutes));

      if (raw + service.duration > Core.CONFIG.closeMinutes) return;
      // Past appointments must actually be in the past.
      if (plan.status === "completed" && raw + service.duration > nowMinutes) return;
      // Upcoming appointments must still be ahead of us.
      if (plan.status === "confirmed" && raw <= nowMinutes) return;

      push({
        barberId: plan.barberId,
        serviceId: plan.serviceId,
        customer: plan.customer,
        date: today,
        time: Core.minutesToTime(raw),
        status: plan.status
      });
    });

    const tomorrowPlan = [
      { barberId: "amine", serviceId: "coupe-simple", time: "10:00", customer: CUSTOMERS[7] },
      { barberId: "youssef", serviceId: "skin-fade", time: "12:30", customer: CUSTOMERS[8] },
      { barberId: "bilal", serviceId: "pack-coupe-barbe", time: "15:00", customer: CUSTOMERS[0] },
      { barberId: "amine", serviceId: "hair-styling", time: "17:30", customer: CUSTOMERS[2] }
    ];

    tomorrowPlan.forEach(function (plan) {
      push({
        barberId: plan.barberId,
        serviceId: plan.serviceId,
        customer: plan.customer,
        date: tomorrow,
        time: plan.time,
        status: "confirmed"
      });
    });

    return records;
  }

  /* ============================================================
     Storage
     ============================================================ */

  /**
   * Translate the engine's fixed storage keys into the demo namespace so the
   * Phase 0 data is never read or overwritten.
   */
  function createDemoStorage(baseStorage) {
    const keys = Core.CONFIG.storageKeys;

    function map(key) {
      if (key === keys.bookings) return CONFIG.bookingsKey;
      if (typeof key === "string" && key.indexOf(keys.corruptBackupPrefix) === 0) {
        return CONFIG.corruptPrefix + key.slice(keys.corruptBackupPrefix.length);
      }
      return "coiffeur-pro-dz.demo.meta." + key;
    }

    return {
      getItem: function (key) { return baseStorage.getItem(map(key)); },
      setItem: function (key, value) { baseStorage.setItem(map(key), value); },
      removeItem: function (key) { baseStorage.removeItem(map(key)); }
    };
  }

  /* ============================================================
     Derived views
     ============================================================ */

  function isUpcoming(booking, now) {
    if (booking.status !== "confirmed") return false;
    const today = Core.todayKey(now);
    if (booking.date > today) return true;
    if (booking.date < today) return false;
    return Core.toMinutes(booking.time) > Core.currentMinutes(now);
  }

  function buildStats(bookings, now) {
    const today = Core.todayKey(now);

    const todayBookings = bookings.filter(function (booking) {
      return booking.date === today;
    });

    const revenue = bookings.reduce(function (sum, booking) {
      return booking.status === "cancelled" ? sum : sum + booking.price;
    }, 0);

    // A barber is "available today" when at least one 30-minute slot is free
    // after the current time.
    const availableBarbers = Core.BARBERS.filter(function (barber) {
      const taken = bookings
        .filter(function (booking) {
          return booking.date === today &&
            booking.barberId === barber.id &&
            booking.status !== "cancelled";
        })
        .map(function (booking) {
          return {
            start: booking.time,
            end: Core.minutesToTime(Core.toMinutes(booking.time) + booking.duration)
          };
        });

      const slots = Core.buildSlots({
        date: today,
        todayKey: today,
        nowMinutes: Core.currentMinutes(now),
        duration: Core.CONFIG.slotStep,
        taken: taken
      });

      return slots.some(function (slot) { return slot.status === "available"; });
    }).length;

    return {
      todayCount: todayBookings.length,
      todayConfirmed: todayBookings.filter(function (booking) { return booking.status === "confirmed"; }).length,
      total: bookings.length,
      completed: bookings.filter(function (booking) { return booking.status === "completed"; }).length,
      cancelled: bookings.filter(function (booking) { return booking.status === "cancelled"; }).length,
      upcoming: bookings.filter(function (booking) { return isUpcoming(booking, now); }).length,
      availableBarbers: availableBarbers,
      revenue: revenue
    };
  }

  function normalizeQuery(value) {
    return String(value == null ? "" : value).trim().toLowerCase();
  }

  function filterBookings(bookings, filters, now) {
    const options = filters || {};
    const query = normalizeQuery(options.query);
    const today = Core.todayKey(now || new Date());

    return bookings.filter(function (booking) {
      if (options.barberId && options.barberId !== "all" && booking.barberId !== options.barberId) return false;
      if (options.status && options.status !== "all" && booking.status !== options.status) return false;
      if (options.date === "today" && booking.date !== today) return false;
      if (!query) return true;

      return [
        booking.clientName,
        booking.phone,
        booking.ticketId,
        booking.service,
        Core.getBarber(booking.barberId) ? Core.getBarber(booking.barberId).name : ""
      ].some(function (field) {
        return String(field || "").toLowerCase().indexOf(query) !== -1;
      });
    });
  }

  /**
   * Day schedule for the dashboard: one row of 30-minute slots per barber with
   * available / booked / completed / cancelled / past states.
   */
  function buildSchedule(bookings, date, now) {
    const today = Core.todayKey(now || new Date());
    const nowMinutes = Core.currentMinutes(now || new Date());
    const serviceDuration = Core.CONFIG.slotStep;

    return Core.BARBERS.map(function (barber) {
      const barberBookings = bookings.filter(function (booking) {
        return booking.date === date && booking.barberId === barber.id;
      });

      const taken = barberBookings
        .filter(function (booking) { return booking.status !== "cancelled"; })
        .map(function (booking) {
          return {
            start: booking.time,
            end: Core.minutesToTime(Core.toMinutes(booking.time) + booking.duration)
          };
        });

      const baseSlots = Core.buildSlots({
        date: date,
        todayKey: today,
        nowMinutes: nowMinutes,
        duration: serviceDuration,
        taken: taken
      });

      const slots = baseSlots.map(function (slot) {
        const start = Core.toMinutes(slot.time);
        const match = barberBookings.find(function (booking) {
          const bookingStart = Core.toMinutes(booking.time);
          return start >= bookingStart && start < bookingStart + booking.duration;
        });

        if (match) {
          return {
            time: slot.time,
            state: match.status,
            ticketId: match.ticketId,
            service: match.service
          };
        }

        return {
          time: slot.time,
          state: slot.status === "past" ? "past" : "available",
          ticketId: null,
          service: null
        };
      });

      return {
        barberId: barber.id,
        name: barber.name,
        initial: barber.initial,
        slots: slots
      };
    });
  }

  /* ============================================================
     Store
     ============================================================ */

  function createDemoStore(options) {
    const opts = options || {};
    const base = opts.storage || null;
    const nowFn = typeof opts.now === "function" ? opts.now : function () { return new Date(); };
    const storage = base ? createDemoStorage(base) : null;
    const engine = storage
      ? Core.createDataService({ storage: storage, now: nowFn })
      : null;

    function requireStorage() {
      if (!storage) throw new Error("DEMO_STORAGE_UNAVAILABLE");
      return storage;
    }

    // Seed data is written with the raw demo key on the base storage. The
    // mapped adapter above is only for the booking engine.
    function writeSeed(records) {
      const target = base || requireStorage();
      const payload = JSON.stringify(records);
      try {
        target.setItem(CONFIG.bookingsKey, payload);
        if (target.getItem(CONFIG.bookingsKey) !== payload) {
          throw new Error("unverified");
        }
      } catch (_error) {
        throw new Error("DEMO_STORAGE_WRITE_FAILED");
      }
      return records;
    }

    function seed() {
      return writeSeed(buildSeed(nowFn()));
    }

    /**
     * Seed on first use, and refresh if the saved demo data no longer covers
     * today or tomorrow (for example the next day, when times are stale).
     */
    async function ensureSeeded() {
      if (!storage) throw new Error("DEMO_STORAGE_UNAVAILABLE");

      let existing = await engine.getAllBookings();
      const today = Core.todayKey(nowFn());
      const tomorrow = Core.addDaysToKey(today, 1);
      const coversToday = existing.some(function (booking) {
        return booking.date === today || booking.date === tomorrow;
      });

      if (!existing.length || !coversToday) {
        writeSeed(buildSeed(nowFn()));
      }

      // Always read back through the engine: records are sanitised and sorted,
      // and a failed write is surfaced rather than reported as success.
      return engine.getAllBookings();
    }

    async function reset() {
      requireStorage();
      try {
        base.removeItem(CONFIG.bookingsKey);
      } catch (_error) {
        throw new Error("DEMO_STORAGE_WRITE_FAILED");
      }
      writeSeed(buildSeed(nowFn()));
      return engine.getAllBookings();
    }

    return {
      isAvailable: Boolean(storage),
      engine: engine,
      contactUrl: CONFIG.contactUrl,
      ensureSeeded: ensureSeeded,
      reset: reset,
      list: function () {
        return engine ? engine.getAllBookings() : Promise.resolve([]);
      },
      create: function (input) {
        if (!engine) return Promise.reject(new Error("DEMO_STORAGE_UNAVAILABLE"));
        return engine.createBooking(input);
      },
      lookup: function (input) {
        if (!engine) return Promise.resolve(null);
        return engine.findBooking(input);
      },
      updateStatus: function (ticketId, status) {
        if (!engine) return Promise.reject(new Error("DEMO_STORAGE_UNAVAILABLE"));
        return engine.updateBookingStatus(ticketId, status);
      },
      stats: function () {
        return ensureSeeded().then(function (bookings) {
          return buildStats(bookings, nowFn());
        });
      },
      schedule: function (date) {
        return ensureSeeded().then(function (bookings) {
          return buildSchedule(bookings, date, nowFn());
        });
      }
    };
  }

  return {
    CONFIG: CONFIG,
    STATUS_LABELS: STATUS_LABELS,
    CUSTOMERS: CUSTOMERS,
    buildSeed: buildSeed,
    buildStats: buildStats,
    buildSchedule: buildSchedule,
    filterBookings: filterBookings,
    createDemoStorage: createDemoStorage,
    createDemoStore: createDemoStore
  };
});
