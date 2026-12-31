"use strict";

/**
 * Phase 0 test suite for booking-core.js.
 * Run with:  node --test tests/
 *
 * No dependencies: uses the Node built-in test runner and assert module.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Core = require("../booking-core.js");

const BOOKINGS_KEY = Core.CONFIG.storageKeys.bookings;

// 2026-06-15 10:00 UTC == 11:00 in Africa/Algiers (UTC+1, no DST).
const NOW = new Date("2026-06-15T10:00:00.000Z");
const TODAY = "2026-06-15";
const TOMORROW = "2026-06-16";

const VALID_INPUT = {
  clientName: "أمين",
  phone: "0551234567",
  serviceId: "coupe-simple",
  barberId: "amine",
  date: TODAY,
  time: "14:00"
};

function memoryStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    _map: map
  };
}

function failingStorage() {
  return {
    getItem() {
      return null;
    },
    setItem() {
      const error = new Error("QuotaExceededError");
      error.name = "QuotaExceededError";
      throw error;
    },
    removeItem() {}
  };
}

function setup(options) {
  const opts = options || {};
  const storage = opts.storage || memoryStorage(opts.seed);
  const service = Core.createDataService({
    storage: storage,
    now: function () {
      return opts.now || NOW;
    }
  });
  return { storage: storage, service: service };
}

function withInput(overrides) {
  return Object.assign({}, VALID_INPUT, overrides || {});
}

async function expectCode(promise, code) {
  await assert.rejects(promise, function (error) {
    assert.equal(error.name, "BookingError");
    assert.equal(error.code, code);
    return true;
  });
}

/* ============================================================
   1. Successful booking
   ============================================================ */

test("creates a valid booking and derives price/duration from the catalogue", async () => {
  const { service } = setup();
  const booking = await service.createBooking(withInput());

  assert.match(booking.ticketId, /^BARB-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(booking.clientName, "أمين");
  assert.equal(booking.phone, "0551234567");
  assert.equal(booking.serviceId, "coupe-simple");
  assert.equal(booking.price, 400, "price must come from the catalogue");
  assert.equal(booking.duration, 20, "duration must come from the catalogue");
  assert.equal(booking.time, "14:00");

  const stored = await service._readBookings();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].ticketId, booking.ticketId);
});

test("ignores manipulated price and duration supplied by the caller", async () => {
  const { service } = setup();
  const booking = await service.createBooking(withInput({ price: 1, duration: 1 }));

  assert.equal(booking.price, 400);
  assert.equal(booking.duration, 20);
});

test("accepts tomorrow's date", async () => {
  const { service } = setup();
  const booking = await service.createBooking(withInput({ date: TOMORROW, time: "09:00" }));
  assert.equal(booking.date, TOMORROW);
});

/* ============================================================
   2-5. Input validation
   ============================================================ */

test("rejects an invalid Algerian phone number", async () => {
  const { service } = setup();
  await expectCode(service.createBooking(withInput({ phone: "0123456789" })), "PHONE_INVALID");
  await expectCode(service.createBooking(withInput({ phone: "05512345" })), "PHONE_INVALID");
  await expectCode(service.createBooking(withInput({ phone: "05512345678" })), "PHONE_INVALID");
});

test("accepts 05, 06 and 07 prefixes and strips separators", async () => {
  const { service } = setup();
  for (const [index, phone] of ["0551234567", "0661234567", "0771234567"].entries()) {
    const booking = await service.createBooking(
      withInput({ phone: phone, time: ["14:00", "15:00", "16:00"][index] })
    );
    assert.equal(booking.phone, phone);
  }
  const spaced = await service.createBooking(withInput({ phone: "055 12 34 567", time: "17:00" }));
  assert.equal(spaced.phone, "0551234567");
});

test("rejects an empty or whitespace-only name", async () => {
  const { service } = setup();
  await expectCode(service.createBooking(withInput({ clientName: "" })), "NAME_REQUIRED");
  await expectCode(service.createBooking(withInput({ clientName: "   " })), "NAME_REQUIRED");
});

test("rejects an excessively long name", async () => {
  const { service } = setup();
  await expectCode(
    service.createBooking(withInput({ clientName: "A".repeat(41) })),
    "NAME_TOO_LONG"
  );
});

test("rejects a manipulated service ID", async () => {
  const { service } = setup();
  await expectCode(service.createBooking(withInput({ serviceId: "free-haircut" })), "SERVICE_INVALID");
  await expectCode(service.createBooking(withInput({ serviceId: null })), "SERVICE_INVALID");
});

test("rejects a manipulated barber ID", async () => {
  const { service } = setup();
  await expectCode(service.createBooking(withInput({ barberId: "owner" })), "BARBER_INVALID");
  await expectCode(service.createBooking(withInput({ barberId: null })), "BARBER_INVALID");
});

/* ============================================================
   6-7. Date and time validation
   ============================================================ */

test("rejects past dates and dates outside the two-day window", async () => {
  const { service } = setup();
  await expectCode(service.createBooking(withInput({ date: "2026-06-14" })), "DATE_OUT_OF_RANGE");
  await expectCode(service.createBooking(withInput({ date: "2026-06-17" })), "DATE_OUT_OF_RANGE");
});

test("rejects malformed or impossible dates", async () => {
  const { service } = setup();
  for (const date of ["2026-6-15", "2026-02-31", "15/06/2026", "", null]) {
    await expectCode(service.createBooking(withInput({ date: date })), "DATE_INVALID");
  }
});

test("rejects times that are malformed, off-grid or outside opening hours", async () => {
  const { service } = setup();
  for (const time of ["", "9:00", "25:00", "14:60", "abc", null]) {
    await expectCode(service.createBooking(withInput({ time: time })), "TIME_INVALID");
  }
  await expectCode(service.createBooking(withInput({ time: "14:07" })), "TIME_INVALID");
  await expectCode(service.createBooking(withInput({ time: "08:00" })), "TIME_OUTSIDE_HOURS");
  await expectCode(service.createBooking(withInput({ time: "21:00" })), "TIME_OUTSIDE_HOURS");
  await expectCode(
    service.createBooking(withInput({ serviceId: "pack-coupe-barbe", time: "20:30" })),
    "TIME_OUTSIDE_HOURS"
  );
});

test("rejects a time that has already passed today", async () => {
  const { service } = setup();
  await expectCode(service.createBooking(withInput({ time: "09:00" })), "TIME_PAST");
  await expectCode(service.createBooking(withInput({ time: "11:00" })), "TIME_PAST");
});

/* ============================================================
   8-9. Duplicate and conflicting bookings
   ============================================================ */

test("rejects a second overlapping booking with the same barber", async () => {
  const { service } = setup();
  await service.createBooking(withInput({ time: "14:00" }));

  await expectCode(
    service.createBooking(withInput({ phone: "0661234567", time: "14:00" })),
    "SLOT_TAKEN"
  );
});

test("rejects a slot that overlaps a longer service", async () => {
  const { service } = setup();
  await service.createBooking(
    withInput({ serviceId: "pack-coupe-barbe", time: "14:00" }) // 14:00–14:35
  );

  await expectCode(
    service.createBooking(withInput({ phone: "0661234567", time: "14:30" })),
    "SLOT_TAKEN"
  );
});

test("rejects two overlapping bookings for the same phone, even with another barber", async () => {
  const { service } = setup();
  await service.createBooking(withInput({ time: "14:00" }));

  await expectCode(
    service.createBooking(withInput({ barberId: "youssef", time: "14:00" })),
    "DUPLICATE_BOOKING"
  );
});

test("allows the same phone to book a non-overlapping slot later the same day", async () => {
  const { service } = setup();
  await service.createBooking(withInput({ time: "14:00" }));
  const second = await service.createBooking(withInput({ time: "16:00" }));
  assert.equal(second.time, "16:00");
});

/* ============================================================
   10-11. Storage reliability
   ============================================================ */

test("throws a storage error and never reports success when the write fails", async () => {
  const { service } = setup({ storage: failingStorage() });
  await expectCode(service.createBooking(withInput()), "STORAGE_WRITE_FAILED");

  const stored = await service._readBookings();
  assert.equal(stored.length, 0);
});

test("throws when no storage is available at all", async () => {
  const service = Core.createDataService({ storage: null, now: () => NOW });
  assert.equal(service.isStorageAvailable(), false);
  await expectCode(service.createBooking(withInput()), "STORAGE_UNAVAILABLE");
});

test("recovers safely from corrupted JSON and quarantines the payload", async () => {
  const storage = memoryStorage({ [BOOKINGS_KEY]: "{this is not json" });
  const { service } = setup({ storage: storage });

  const slots = await service.getTakenSlots(TODAY, "amine");
  assert.deepEqual(slots, []);

  assert.equal(storage.getItem(BOOKINGS_KEY), "[]", "corrupt payload is reset after backup");

  const backupKeys = Array.from(storage._map.keys()).filter((key) =>
    key.startsWith(Core.CONFIG.storageKeys.corruptBackupPrefix)
  );
  assert.equal(backupKeys.length, 1, "raw payload is preserved in a backup key");
  assert.equal(storage.getItem(backupKeys[0]), "{this is not json");
});

test("drops invalid stored records without crashing", async () => {
  const seed = [
    { ticketId: "HACK", clientName: "X", phone: "0551234567", service: "Coupe", barberId: "amine", date: TODAY, time: "14:00", duration: 20, price: 400 },
    { ticketId: "BARB-ABC123", clientName: "Valid", phone: "0551234567", service: "Coupe", barberId: "amine", date: TODAY, time: "15:00", duration: 20, price: 400 },
    { ticketId: "BARB-ABC124", clientName: "Bad phone", phone: "123", service: "Coupe", barberId: "amine", date: TODAY, time: "16:00", duration: 20, price: 400 }
  ];
  const { service } = setup({ seed: { [BOOKINGS_KEY]: JSON.stringify(seed) } });

  const stored = await service._readBookings();
  assert.equal(stored.length, 1);
  assert.equal(stored[0].ticketId, "BARB-ABC123");
});

test("recovers from a non-array JSON payload", async () => {
  const { service } = setup({ seed: { [BOOKINGS_KEY]: JSON.stringify({ evil: true }) } });
  assert.deepEqual(await service._readBookings(), []);
});

test("a read failure is reported and never overwrites existing data", async () => {
  const writes = [];
  const storage = {
    getItem(key) {
      if (key === BOOKINGS_KEY) {
        const error = new Error("SecurityError");
        error.name = "SecurityError";
        throw error;
      }
      return null;
    },
    setItem(key, value) {
      writes.push([key, value]);
    },
    removeItem() {}
  };

  const service = Core.createDataService({ storage: storage, now: () => NOW });

  await expectCode(service.getTakenSlots(TODAY, "amine"), "STORAGE_READ_FAILED");
  await expectCode(service.getBookingsForDate(TODAY), "STORAGE_READ_FAILED");
  await expectCode(service.findBooking({ ticketId: "BARB-ABC123", phone: "0551234567" }), "STORAGE_READ_FAILED");
  await expectCode(service.createBooking(withInput()), "STORAGE_READ_FAILED");

  assert.deepEqual(writes, [], "nothing is written when the store could not be read");
});

/* ============================================================
   12. Public lookup security
   ============================================================ */

test("lookup requires BOTH the ticket ID and the matching phone", async () => {
  const { service } = setup();
  const booking = await service.createBooking(withInput());

  const found = await service.findBooking({ ticketId: booking.ticketId, phone: "0551234567" });
  assert.ok(found);
  assert.equal(found.ticketId, booking.ticketId);

  // Ticket only -> refused.
  assert.equal(await service.findBooking({ ticketId: booking.ticketId }), null);
  // Wrong phone -> refused.
  assert.equal(await service.findBooking({ ticketId: booking.ticketId, phone: "0661234567" }), null);
  // Ticket suffix only -> refused.
  assert.equal(await service.findBooking({ ticketId: "104", phone: "0551234567" }), null);
  // Lowercase ticket is normalised, but phone is still required.
  assert.ok(await service.findBooking({ ticketId: booking.ticketId.toLowerCase(), phone: "0551234567" }));
});

test("sequential ticket IDs cannot enumerate bookings", async () => {
  const { service } = setup();
  const booking = await service.createBooking(withInput());

  for (let value = 100; value <= 300; value += 1) {
    const found = await service.findBooking({ ticketId: "BARB-" + value, phone: "0551234567" });
    assert.equal(found, null, "ticket " + value + " must not resolve");
  }

  // Sanity check: the real random ticket still resolves.
  assert.ok(await service.findBooking({ ticketId: booking.ticketId, phone: "0551234567" }));
});

test("generated ticket IDs are random and collision-free", () => {
  const seen = new Set();
  for (let index = 0; index < 1000; index += 1) {
    const id = Core.generateTicketId(seen);
    assert.match(id, /^BARB-[A-HJ-NP-Z2-9]{6}$/);
    assert.equal(seen.has(id), false);
    seen.add(id);
  }
});

/* ============================================================
   13. Slot generation edge cases
   ============================================================ */

test("buildSlots marks past slots and conflicting slots", () => {
  const slots = Core.buildSlots({
    date: TODAY,
    todayKey: TODAY,
    nowMinutes: 11 * 60,
    duration: 20,
    taken: [{ start: "14:00", end: "14:20" }]
  });

  const byTime = Object.fromEntries(slots.map((slot) => [slot.time, slot.status]));
  assert.equal(byTime["09:00"], "past");
  assert.equal(byTime["11:00"], "past");
  assert.equal(byTime["11:30"], "available");
  assert.equal(byTime["14:00"], "booked");
  assert.equal(byTime["14:30"], "available");
});

test("buildSlots returns nothing when the service does not fit", () => {
  assert.deepEqual(
    Core.buildSlots({ date: TODAY, todayKey: TODAY, nowMinutes: 0, duration: 24 * 60, taken: [] }),
    []
  );
});

test("all generated slots stay inside opening hours", () => {
  const slots = Core.buildSlots({
    date: TOMORROW,
    todayKey: TODAY,
    nowMinutes: 0,
    duration: 35,
    taken: []
  });

  assert.ok(slots.length > 0);
  for (const slot of slots) {
    const start = Core.toMinutes(slot.time);
    assert.ok(start >= Core.CONFIG.openMinutes);
    assert.ok(start + 35 <= Core.CONFIG.closeMinutes);
  }
});

test("barber availability counts free slots for the selected service", async () => {
  const { service } = setup();
  await service.createBooking(withInput({ time: "14:00" }));

  const availability = await service.getBarberAvailability(TODAY, "coupe-simple");
  const amine = availability.find((entry) => entry.barberId === "amine");
  const youssef = availability.find((entry) => entry.barberId === "youssef");

  assert.equal(amine.bookedCount, 1);
  assert.equal(amine.availableCount, youssef.availableCount - 1);
});

/* ============================================================
   14. Date helpers and XSS-shaped input
   ============================================================ */

test("date helpers handle month and year boundaries", () => {
  assert.equal(Core.addDaysToKey("2026-01-31", 1), "2026-02-01");
  assert.equal(Core.addDaysToKey("2026-12-31", 1), "2027-01-01");
  assert.equal(Core.addDaysToKey("2026-03-01", -1), "2026-02-28");
  assert.equal(Core.parseDateKey("2026-02-31"), null);
});

test("names reject markup but accept Arabic, French and apostrophes", () => {
  assert.equal(Core.validateName("عبد الرحمن").ok, true);
  assert.equal(Core.validateName("Jean-Pierre").ok, true);
  assert.equal(Core.validateName("O'Brien").ok, true);
  assert.equal(Core.validateName("A. Karim").ok, true);

  for (const malicious of [
    "<img src=x onerror=alert(1)>",
    "<script>alert(1)</script>",
    "Amine <b>",
    "javascript:alert(1)"
  ]) {
    assert.equal(Core.validateName(malicious).ok, false, malicious + " must be rejected");
  }
});

test("phone validation only accepts 10-digit Algerian mobile numbers", () => {
  assert.equal(Core.isValidPhone("0551234567"), true);
  assert.equal(Core.isValidPhone("055 12 34 567"), true);
  assert.equal(Core.isValidPhone("+213551234567"), false);
  assert.equal(Core.isValidPhone("0451234567"), false);
  assert.equal(Core.isValidPhone(""), false);
});

test("localStorage adapter returns null when storage is missing or blocked", () => {
  assert.equal(Core.createLocalStorageAdapter(null), null);

  const blocked = {
    localStorage: {
      setItem() {
        throw new Error("SecurityError");
      },
      getItem() {
        return null;
      },
      removeItem() {}
    }
  };
  assert.equal(Core.createLocalStorageAdapter(blocked), null);

  const working = memoryStorage();
  assert.equal(Core.createLocalStorageAdapter({ localStorage: working }), working);
});

/* ============================================================
   Static guards for the UI layer
   ============================================================ */

test("app.js contains no innerHTML sink for dynamic content", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.equal(source.includes("innerHTML"), false, "app.js must not use innerHTML");
});

test("admin.html is a clearly labelled demo dashboard, not a gated admin", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "admin.html"), "utf8");
  assert.match(html, /<meta name="robots" content="noindex,nofollow"/);
  assert.match(html, /data-page="dashboard"/);
  assert.match(html, /id="demoStats"/);
  assert.match(html, /id="resetDemoBtn"/);
  assert.match(html, /<script src="demo-core.js" defer><\/script>/);
  assert.match(html, /<script src="demo.js" defer><\/script>/);
  assert.match(html, /نسخة تجريبية/);
  // The old dev gate is gone: the dashboard only ever shows demo data.
  assert.equal(html.includes("adminLocked"), false);
});

test("demo UI never uses innerHTML for dynamic content", () => {
  for (const file of ["app.js", "demo.js"]) {
    const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.equal(source.includes("innerHTML"), false, file + " must not use innerHTML");
  }
});

test("demo data lives in its own storage namespace", () => {
  const demo = fs.readFileSync(path.join(__dirname, "..", "demo-core.js"), "utf8");
  assert.match(demo, /coiffeur-pro-dz\.demo\.bookings\.v1/);
  assert.match(demo, /createDemoStorage/);

  const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.equal(
    app.includes("Core.createDataService({ storage: storage })"),
    false,
    "the booking UI must never bind the Phase 0 production store"
  );
  assert.match(app, /demoStore\.engine/);
});

test("pages pin Lucide with an SRI hash instead of @latest", () => {
  for (const file of ["index.html", "admin.html", "test-metrics.html", "test-success.html"]) {
    const html = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
    assert.equal(html.includes("lucide@latest"), false, file + " must not use @latest");
    assert.match(html, /lucide@0\.469\.0/, file + " must pin Lucide 0.469.0");
    assert.match(html, /integrity="sha384-/, file + " must include an SRI hash");
  }
});
