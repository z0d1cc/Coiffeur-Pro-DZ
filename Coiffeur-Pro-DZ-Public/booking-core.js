/*!
 * Coiffeur Pro DZ — booking-core.js
 * Phase 0: pure booking logic shared by the browser UI and the Node test suite.
 *
 * Design rules:
 *  - No DOM access, no framework, no third-party dependency.
 *  - Every value that comes from a user is validated here, not only in the UI.
 *  - Prices and durations are always derived from the local catalogue; the
 *    browser is never allowed to supply them.
 *  - Storage failures are surfaced as errors. A booking is only reported as
 *    successful after the write has been verified.
 *
 * Works in the browser (window.BookingCore) and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.BookingCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ============================================================
     Configuration
     ============================================================ */

  const CONFIG = Object.freeze({
    timeZone: "Africa/Algiers",
    openMinutes: 9 * 60,   // 09:00
    closeMinutes: 21 * 60, // 21:00
    slotStep: 30,          // slots start every 30 minutes
    advanceDays: 1,        // today + tomorrow only
    // Appointment lifecycle. Cancelled bookings never block a slot again.
    statuses: Object.freeze(["confirmed", "completed", "cancelled"]),
    ticketPrefix: "BARB",
    ticketRandomLength: 6,
    // Ambiguous characters (I, O, 0, 1) are intentionally excluded so a
    // ticket can be read aloud or typed from a printed receipt.
    ticketAlphabet: "ABCDEFGHJKLMNPQRSTUVWXYZ23456789",
    limits: Object.freeze({
      nameMax: 40,
      phoneDigits: 10
    }),
    storageKeys: Object.freeze({
      bookings: "coiffeur-pro-dz.bookings.v1",
      sequence: "coiffeur-pro-dz.ticket-sequence.v1",
      corruptBackupPrefix: "coiffeur-pro-dz.bookings.corrupt."
    })
  });

  /* ============================================================
     Catalogue (single source of truth for price and duration)
     ============================================================ */

  const SERVICES = Object.freeze(
    [
      { id: "coupe-simple", name: "Coupe Simple", ar: "حلاقة بسيطة", duration: 20, price: 400, icon: "scissors" },
      { id: "barbe-contours", name: "Barbe & Contours", ar: "لحية وتحديد", duration: 15, price: 300, icon: "brush" },
      { id: "pack-coupe-barbe", name: "Pack Coupe + Barbe", ar: "حلاقة ولحية", duration: 35, price: 600, icon: "sparkles" },
      { id: "skin-fade", name: "Skin Fade", ar: "تدريج ناعم", duration: 30, price: 500, icon: "zap" },
      { id: "hair-styling", name: "Hair Styling", ar: "تصفيف الشعر", duration: 20, price: 350, icon: "wind" },
      { id: "soin-visage", name: "Soin Visage Express", ar: "عناية سريعة بالوجه", duration: 30, price: 800, icon: "droplets" }
    ].map(Object.freeze)
  );

  const BARBERS = Object.freeze(
    [
      { id: "amine", name: "Amine", initial: "A" },
      { id: "youssef", name: "Youssef", initial: "Y" },
      { id: "bilal", name: "Bilal", initial: "B" }
    ].map(Object.freeze)
  );

  /* ============================================================
     Errors
     ============================================================ */

  /**
   * A typed, user-safe error. `code` is stable for tests; `message` is the
   * Arabic string shown to the customer.
   */
  class BookingError extends Error {
    constructor(code, message) {
      super(message);
      this.name = "BookingError";
      this.code = code;
    }
  }

  function fail(code, message) {
    return { ok: false, code: code, message: message };
  }

  /* ============================================================
     Small helpers
     ============================================================ */

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function normalizePhone(value) {
    return String(value == null ? "" : value).replace(/\D/g, "");
  }

  function isValidPhone(value) {
    const digits = normalizePhone(value);
    return digits.length === CONFIG.limits.phoneDigits && /^0[567]\d{8}$/.test(digits);
  }

  /**
   * Names may contain Arabic/Latin letters, marks, spaces, apostrophes,
   * hyphens and dots. Control characters are stripped first. This rejects
   * markup such as `<img onerror=...>` before it can ever be stored.
   */
  const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}\s'’.-]*$/u;

  function validateName(value) {
    const name = String(value == null ? "" : value)
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    if (!name) return fail("NAME_REQUIRED", "أدخل اسمك الأول.");
    if (name.length > CONFIG.limits.nameMax) {
      return fail("NAME_TOO_LONG", "الاسم طويل جداً (" + CONFIG.limits.nameMax + " حرفاً كحد أقصى).");
    }
    if (!NAME_PATTERN.test(name)) {
      return fail("NAME_INVALID", "الاسم يحتوي على رموز غير مسموحة.");
    }
    return { ok: true, value: name };
  }

  function getService(serviceId) {
    return SERVICES.find(function (service) { return service.id === serviceId; }) || null;
  }

  function getBarber(barberId) {
    return BARBERS.find(function (barber) { return barber.id === barberId; }) || null;
  }

  /* ============================================================
     Date & time (always evaluated in Africa/Algiers)
     ============================================================ */

  function getAlgiersParts(date) {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: CONFIG.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23"
    });

    const parts = {};
    formatter.formatToParts(date).forEach(function (part) {
      parts[part.type] = part.value;
    });

    return {
      year: Number(parts.year),
      month: Number(parts.month),
      day: Number(parts.day),
      hour: Number(parts.hour),
      minute: Number(parts.minute)
    };
  }

  function toDateKey(parts) {
    return parts.year + "-" + pad2(parts.month) + "-" + pad2(parts.day);
  }

  function parseDateKey(key) {
    if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;

    const segments = key.split("-").map(Number);
    const year = segments[0];
    const month = segments[1];
    const day = segments[2];
    const date = new Date(Date.UTC(year, month - 1, day));

    // Reject impossible dates such as 2026-02-31.
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() + 1 !== month ||
      date.getUTCDate() !== day
    ) {
      return null;
    }

    return { year: year, month: month, day: day };
  }

  function todayKey(now) {
    return toDateKey(getAlgiersParts(now || new Date()));
  }

  function addDaysToKey(key, days) {
    const parsed = parseDateKey(key);
    if (!parsed) return null;

    const date = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day + Number(days || 0)));
    return toDateKey({
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate()
    });
  }

  function currentMinutes(now) {
    const parts = getAlgiersParts(now || new Date());
    return parts.hour * 60 + parts.minute;
  }

  /** Today and tomorrow, in Algiers time. */
  function getAvailableDateKeys(now) {
    const base = todayKey(now);
    const keys = [];
    for (let offset = 0; offset <= CONFIG.advanceDays; offset += 1) {
      keys.push(addDaysToKey(base, offset));
    }
    return keys;
  }

  function keyToUtcDate(key) {
    const parsed = parseDateKey(key);
    if (!parsed) return null;
    return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day));
  }

  function formatShortDate(key, offset) {
    const date = keyToUtcDate(key);
    if (!date) return "—";

    const formatted = new Intl.DateTimeFormat("ar-DZ-u-nu-latn-ca-gregory", {
      weekday: "short",
      day: "numeric",
      month: "long",
      timeZone: "UTC"
    }).format(date);

    return offset === 0 ? "اليوم · " + formatted : "غداً · " + formatted;
  }

  function formatLongDate(key) {
    const date = keyToUtcDate(key);
    if (!date) return "—";

    return new Intl.DateTimeFormat("ar-DZ-u-nu-latn-ca-gregory", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC"
    }).format(date);
  }

  function isValidTimeString(time) {
    return /^([01]\d|2[0-3]):([0-5]\d)$/.test(String(time == null ? "" : time));
  }

  function toMinutes(time) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time == null ? "" : time));
    if (!match) return NaN;
    return Number(match[1]) * 60 + Number(match[2]);
  }

  function minutesToTime(total) {
    if (!Number.isFinite(total) || total < 0) return null;
    const hours = Math.floor(total / 60);
    const minutes = total % 60;
    if (hours > 23) return null;
    return pad2(hours) + ":" + pad2(minutes);
  }

  function getOpenState(now) {
    const minutes = currentMinutes(now);
    return {
      isOpen: minutes >= CONFIG.openMinutes && minutes < CONFIG.closeMinutes,
      minutes: minutes
    };
  }

  /* ============================================================
     Slot generation
     ============================================================ */

  /**
   * Build the visible slot grid for one barber and one service duration.
   * @param {{date:string, todayKey:string, nowMinutes:number, duration:number, taken:Array}} params
   * @returns {Array<{time:string, status:"available"|"past"|"booked"}>}
   */
  function buildSlots(params) {
    const input = params || {};
    const date = input.date;
    const duration = Number(input.duration);
    const today = input.todayKey;
    const nowMinutes = Number(input.nowMinutes);

    if (!parseDateKey(date) || !Number.isFinite(duration) || duration <= 0) return [];

    const takenRanges = (Array.isArray(input.taken) ? input.taken : [])
      .map(function (range) {
        return { start: toMinutes(range && range.start), end: toMinutes(range && range.end) };
      })
      .filter(function (range) {
        return Number.isFinite(range.start) && Number.isFinite(range.end);
      });

    const slots = [];

    for (let start = CONFIG.openMinutes; start + duration <= CONFIG.closeMinutes; start += CONFIG.slotStep) {
      let status = "available";

      if (date === today && Number.isFinite(nowMinutes) && start <= nowMinutes) {
        status = "past";
      }

      if (status === "available") {
        const end = start + duration;
        const overlaps = takenRanges.some(function (range) {
          return start < range.end && range.start < end;
        });
        if (overlaps) status = "booked";
      }

      slots.push({ time: minutesToTime(start), status: status });
    }

    return slots;
  }

  /* ============================================================
     Storage
     ============================================================ */

  /**
   * Cryptographically random ticket ID. Random IDs remove the sequential
   * enumeration problem and the old read-modify-write race on a counter.
   */
  function generateTicketId(existingIds) {
    const existing = existingIds instanceof Set
      ? existingIds
      : new Set(Array.isArray(existingIds) ? existingIds : []);

    const cryptoObj = typeof crypto !== "undefined" && crypto && typeof crypto.getRandomValues === "function"
      ? crypto
      : null;
    const alphabet = CONFIG.ticketAlphabet;

    for (let attempt = 0; attempt < 12; attempt += 1) {
      let suffix = "";

      if (cryptoObj) {
        const bytes = new Uint8Array(CONFIG.ticketRandomLength);
        cryptoObj.getRandomValues(bytes);
        for (let index = 0; index < bytes.length; index += 1) {
          suffix += alphabet[bytes[index] % alphabet.length];
        }
      } else {
        for (let index = 0; index < CONFIG.ticketRandomLength; index += 1) {
          suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
        }
      }

      const ticketId = CONFIG.ticketPrefix + "-" + suffix;
      if (!existing.has(ticketId)) return ticketId;
    }

    throw new BookingError("TICKET_GENERATION_FAILED", "تعذر إنشاء رقم تذكرة. حاول مرة أخرى.");
  }

  /**
   * Returns a working localStorage object, or null when storage is blocked
   * (private mode, disabled cookies, file:// restrictions, etc.).
   */
  function createLocalStorageAdapter(win) {
    const target = win || (typeof window !== "undefined" ? window : null);
    if (!target) return null;

    let storage = null;
    try {
      storage = target.localStorage;
    } catch (_error) {
      return null;
    }
    if (!storage) return null;

    // Probe with a real write: Safari private mode exposes localStorage but
    // throws on setItem.
    try {
      const probe = "__coiffeur_pro_dz_probe__";
      storage.setItem(probe, "1");
      const ok = storage.getItem(probe) === "1";
      storage.removeItem(probe);
      return ok ? storage : null;
    } catch (_error) {
      return null;
    }
  }

  /**
   * Create a data service backed by any synchronous storage adapter.
   * In tests, pass a Map-based fake; in the browser, pass localStorage.
   *
   * @param {{storage?: object|null, now?: () => Date}} options
   */
  function createDataService(options) {
    const opts = options || {};
    const storage = opts.storage || null;
    const nowFn = typeof opts.now === "function" ? opts.now : function () { return new Date(); };
    const keys = CONFIG.storageKeys;

    function requireStorage() {
      if (!storage) {
        throw new BookingError(
          "STORAGE_UNAVAILABLE",
          "تعذر الوصول إلى تخزين هذا المتصفح، لذلك لن يُحفظ الحجز. اسمح بالتخزين أو افتح الموقع في نافذة عادية ثم أعد المحاولة."
        );
      }
      return storage;
    }

    /** Best-effort preservation of unreadable data so nothing is silently lost. */
    function quarantineCorruptPayload(raw) {
      try {
        storage.setItem(keys.corruptBackupPrefix + Date.now(), raw);
        storage.setItem(keys.bookings, "[]");
      } catch (_error) {
        // If even the backup fails there is nothing safe left to do.
      }
    }

    /**
     * Normalise a stored record. Returns null for records that cannot be
     * trusted. Names are kept (rendered as text, never HTML) but capped.
     */
    function sanitizeStoredBooking(item) {
      if (!item || typeof item !== "object" || Array.isArray(item)) return null;

      const ticketId = String(item.ticketId || "").trim().toUpperCase();
      if (!/^BARB-[A-Z0-9]{3,12}$/.test(ticketId)) return null;

      const clientName = String(item.clientName || "").replace(/[\u0000-\u001F\u007F]/g, " ").trim();
      if (!clientName || clientName.length > 200) return null;

      const phone = normalizePhone(item.phone);
      if (!isValidPhone(phone)) return null;

      const service = String(item.service || "").trim();
      if (!service || service.length > 80) return null;

      if (!getBarber(item.barberId)) return null;
      if (!parseDateKey(item.date)) return null;
      if (!isValidTimeString(item.time)) return null;

      const duration = Number(item.duration);
      if (!Number.isInteger(duration) || duration < 1 || duration > 240) return null;

      const price = Number(item.price);
      if (!Number.isFinite(price) || price < 0 || price > 1000000) return null;

      // Older Phase 0 records have no status: they are confirmed by default.
      const status = CONFIG.statuses.indexOf(item.status) !== -1 ? item.status : "confirmed";

      return {
        ticketId: ticketId,
        clientName: clientName,
        phone: phone,
        service: service,
        serviceId: typeof item.serviceId === "string" ? item.serviceId : null,
        barberId: item.barberId,
        date: item.date,
        time: item.time,
        duration: duration,
        price: price,
        status: status,
        createdAt: typeof item.createdAt === "string" ? item.createdAt : null
      };
    }

    async function readBookings() {
      if (!storage) return [];

      let raw;
      try {
        raw = storage.getItem(keys.bookings);
      } catch (_error) {
        // Never pretend the store is empty: that would let a later write
        // overwrite bookings that actually exist but could not be read.
        throw new BookingError(
          "STORAGE_READ_FAILED",
          "تعذر قراءة الحجوزات المحفوظة على هذا الجهاز. أعد تحميل الصفحة أو اسمح بالتخزين ثم حاول مرة أخرى."
        );
      }
      if (!raw) return [];

      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch (_error) {
        quarantineCorruptPayload(raw);
        return [];
      }

      if (!Array.isArray(parsed)) {
        quarantineCorruptPayload(raw);
        return [];
      }

      const valid = [];
      let dropped = 0;
      parsed.forEach(function (item) {
        const record = sanitizeStoredBooking(item);
        if (record) valid.push(record);
        else dropped += 1;
      });

      if (dropped > 0 && typeof console !== "undefined" && console.warn) {
        console.warn("[Coiffeur Pro DZ] Dropped " + dropped + " invalid stored booking record(s).");
      }

      return valid;
    }

    /**
     * Write and verify. Throws instead of falling back to memory: a customer
     * must never see a confirmation for a booking that was not persisted.
     */
    async function writeBookings(bookings) {
      const store = requireStorage();
      const payload = JSON.stringify(bookings);

      try {
        store.setItem(keys.bookings, payload);
      } catch (_error) {
        throw new BookingError(
          "STORAGE_WRITE_FAILED",
          "تعذر حفظ الحجز على هذا الجهاز (قد يكون التخزين ممتلئاً أو محظوراً). لم يتم تأكيد الحجز، حاول مرة أخرى."
        );
      }

      let stored = null;
      try {
        stored = store.getItem(keys.bookings);
      } catch (_error) {
        stored = null;
      }

      if (stored !== payload) {
        throw new BookingError(
          "STORAGE_WRITE_FAILED",
          "تعذر التحقق من حفظ الحجز على هذا الجهاز. لم يتم تأكيد الحجز، حاول مرة أخرى."
        );
      }
    }

    async function getServices() {
      return SERVICES.slice();
    }

    async function getBarbers() {
      return BARBERS.slice();
    }

    async function getTakenSlots(date, barberId) {
      if (!parseDateKey(date) || !getBarber(barberId)) return [];

      const bookings = await readBookings();
      return bookings
        .filter(function (booking) {
          // A cancelled appointment frees its slot again.
          return booking.date === date &&
            booking.barberId === barberId &&
            booking.status !== "cancelled";
        })
        .map(function (booking) {
          const startMinutes = toMinutes(booking.time);
          return {
            ticketId: booking.ticketId,
            start: booking.time,
            end: minutesToTime(startMinutes + booking.duration),
            duration: booking.duration
          };
        })
        .sort(function (a, b) { return a.start.localeCompare(b.start); });
    }

    /**
     * Availability summary for the barber cards. Counts are based on the
     * selected service's duration, so the label is accurate.
     */
    async function getBarberAvailability(date, serviceId) {
      const service = getService(serviceId);
      if (!service || !parseDateKey(date)) return [];

      const now = nowFn();
      const today = todayKey(now);
      const nowMinutes = currentMinutes(now);
      const bookings = await readBookings();

      return BARBERS.map(function (barber) {
        const taken = bookings
          .filter(function (booking) {
            return booking.date === date &&
              booking.barberId === barber.id &&
              booking.status !== "cancelled";
          })
          .map(function (booking) {
            return {
              start: booking.time,
              end: minutesToTime(toMinutes(booking.time) + booking.duration)
            };
          });

        const slots = buildSlots({
          date: date,
          todayKey: today,
          nowMinutes: nowMinutes,
          duration: service.duration,
          taken: taken
        });

        const availableCount = slots.filter(function (slot) { return slot.status === "available"; }).length;

        return {
          barberId: barber.id,
          bookedCount: taken.length,
          availableCount: availableCount,
          fullyBooked: availableCount === 0
        };
      });
    }

    async function getBookingsForDate(date) {
      if (!parseDateKey(date)) return [];
      const bookings = await readBookings();
      return bookings
        .filter(function (booking) { return booking.date === date; })
        .sort(function (a, b) { return a.time.localeCompare(b.time); });
    }

    /** All bookings, newest slot first. Used by the demo dashboard. */
    async function getAllBookings() {
      const bookings = await readBookings();
      return bookings.slice().sort(function (a, b) {
        const left = a.date + " " + a.time;
        const right = b.date + " " + b.time;
        return right.localeCompare(left);
      });
    }

    /**
     * Move a booking through its lifecycle. Status is validated here so a
     * manipulated value can never reach storage.
     */
    async function updateBookingStatus(ticketId, status) {
      const ticket = String(ticketId == null ? "" : ticketId).trim().toUpperCase();
      if (!/^BARB-[A-Z0-9]{3,12}$/.test(ticket)) {
        throw new BookingError("TICKET_INVALID", "رقم التذكرة غير صالح.");
      }
      if (CONFIG.statuses.indexOf(status) === -1) {
        throw new BookingError("STATUS_INVALID", "حالة الحجز غير صالحة.");
      }

      const bookings = await readBookings();
      const index = bookings.findIndex(function (booking) { return booking.ticketId === ticket; });
      if (index === -1) throw new BookingError("BOOKING_NOT_FOUND", "لم يتم العثور على هذا الحجز.");

      bookings[index] = Object.assign({}, bookings[index], { status: status });
      await writeBookings(bookings);
      return bookings[index];
    }

    /**
     * Create a booking. All values are re-validated here, and price/duration
     * come from the catalogue, never from the caller.
     */
    async function createBooking(input) {
      const payload = input || {};
      const now = nowFn();

      const nameResult = validateName(payload.clientName);
      if (!nameResult.ok) throw new BookingError(nameResult.code, nameResult.message);

      const phone = normalizePhone(payload.phone);
      if (!isValidPhone(phone)) {
        throw new BookingError("PHONE_INVALID", "أدخل رقم هاتف جزائري صالح من 10 أرقام.");
      }

      const service = getService(payload.serviceId);
      if (!service) throw new BookingError("SERVICE_INVALID", "الخدمة المختارة غير صالحة.");

      const barber = getBarber(payload.barberId);
      if (!barber) throw new BookingError("BARBER_INVALID", "الحلاق المختار غير صالح.");

      if (!parseDateKey(payload.date)) {
        throw new BookingError("DATE_INVALID", "اختر التاريخ والوقت أولاً.");
      }

      const allowedDates = getAvailableDateKeys(now);
      if (allowedDates.indexOf(payload.date) === -1) {
        throw new BookingError("DATE_OUT_OF_RANGE", "الحجز متاح لليوم وللغد فقط.");
      }

      const start = toMinutes(payload.time);
      if (!Number.isFinite(start)) {
        throw new BookingError("TIME_INVALID", "اختر وقتاً صالحاً.");
      }
      if (start % CONFIG.slotStep !== 0) {
        throw new BookingError("TIME_INVALID", "اختر وقتاً من الأوقات المعروضة.");
      }
      if (start < CONFIG.openMinutes || start + service.duration > CONFIG.closeMinutes) {
        throw new BookingError("TIME_OUTSIDE_HOURS", "هذا الوقت خارج ساعات العمل.");
      }
      if (payload.date === allowedDates[0] && start <= currentMinutes(now)) {
        throw new BookingError("TIME_PAST", "هذا الوقت انتهى. اختر وقتاً آخر.");
      }

      const bookings = await readBookings();

      // 1) The barber must be free for the whole service duration.
      const sameBarber = bookings.filter(function (booking) {
        return booking.date === payload.date &&
          booking.barberId === barber.id &&
          booking.status !== "cancelled";
      });

      for (let index = 0; index < sameBarber.length; index += 1) {
        const existing = sameBarber[index];
        const existingStart = toMinutes(existing.time);
        if (start < existingStart + existing.duration && existingStart < start + service.duration) {
          throw new BookingError("SLOT_TAKEN", "هذا الوقت محجوز مع هذا الحلاق. اختر وقتاً آخر.");
        }
      }

      // 2) The same phone cannot hold two overlapping appointments.
      for (let index = 0; index < bookings.length; index += 1) {
        const existing = bookings[index];
        if (existing.phone !== phone || existing.date !== payload.date) continue;
        if (existing.status === "cancelled") continue;
        const existingStart = toMinutes(existing.time);
        if (start < existingStart + existing.duration && existingStart < start + service.duration) {
          throw new BookingError("DUPLICATE_BOOKING", "لديك حجز بالفعل في هذا الوقت. اختر وقتاً آخر.");
        }
      }

      const record = {
        ticketId: generateTicketId(bookings.map(function (booking) { return booking.ticketId; })),
        clientName: nameResult.value,
        phone: phone,
        service: service.name,
        serviceId: service.id,
        barberId: barber.id,
        date: payload.date,
        time: minutesToTime(start),
        duration: service.duration,
        price: service.price,
        status: "confirmed",
        createdAt: now.toISOString()
      };

      bookings.push(record);
      await writeBookings(bookings);
      return record;
    }

    /**
     * Secure-by-design lookup: the ticket ID AND the matching phone number are
     * both required. Ticket suffixes and ticket-only queries never match.
     */
    async function findBooking(input) {
      const payload = input || {};
      const ticketId = String(payload.ticketId || "").trim().toUpperCase();
      const phone = normalizePhone(payload.phone);

      if (!/^BARB-[A-Z0-9]{3,12}$/.test(ticketId)) return null;
      if (!isValidPhone(phone)) return null;

      const bookings = await readBookings();
      return bookings.find(function (booking) {
        return booking.ticketId === ticketId && booking.phone === phone;
      }) || null;
    }

    return {
      isStorageAvailable: function () { return Boolean(storage); },
      getServices: getServices,
      getBarbers: getBarbers,
      getTakenSlots: getTakenSlots,
      getBarberAvailability: getBarberAvailability,
      getBookingsForDate: getBookingsForDate,
      getAllBookings: getAllBookings,
      updateBookingStatus: updateBookingStatus,
      createBooking: createBooking,
      findBooking: findBooking,
      _readBookings: readBookings
    };
  }

  return {
    CONFIG: CONFIG,
    SERVICES: SERVICES,
    BARBERS: BARBERS,
    BookingError: BookingError,
    getService: getService,
    getBarber: getBarber,
    normalizePhone: normalizePhone,
    isValidPhone: isValidPhone,
    validateName: validateName,
    parseDateKey: parseDateKey,
    todayKey: todayKey,
    addDaysToKey: addDaysToKey,
    currentMinutes: currentMinutes,
    getAvailableDateKeys: getAvailableDateKeys,
    formatShortDate: formatShortDate,
    formatLongDate: formatLongDate,
    isValidTimeString: isValidTimeString,
    toMinutes: toMinutes,
    minutesToTime: minutesToTime,
    getOpenState: getOpenState,
    buildSlots: buildSlots,
    createLocalStorageAdapter: createLocalStorageAdapter,
    createDataService: createDataService,
    generateTicketId: generateTicketId
  };
});
