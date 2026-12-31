"use strict";

/**
 * Tests for demo-core.js (sales demo domain layer).
 * Run with:  npm test
 */

const test = require("node:test");
const assert = require("node:assert/strict");

const Core = require("../booking-core.js");
const Demo = require("../demo-core.js");

const DEMO_KEY = Demo.CONFIG.bookingsKey;
const PROD_KEY = Core.CONFIG.storageKeys.bookings;

function memoryStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    _map: map
  };
}

// A mid-afternoon demo time: completed, upcoming and cancelled all fit today.
const NOW = new Date("2026-06-15T14:00:00.000Z"); // 15:00 in Algiers
const TODAY = "2026-06-15";
const TOMORROW = "2026-06-16";

function store(storage) {
  return Demo.createDemoStore({
    storage: storage || memoryStorage(),
    now: function () { return NOW; }
  });
}

function overlaps(a, b) {
  const aStart = Core.toMinutes(a.time);
  const bStart = Core.toMinutes(b.time);
  return a.date === b.date && aStart < bStart + b.duration && bStart < aStart + a.duration;
}

test("seed produces fictional, valid records for today and tomorrow only", () => {
  const records = Demo.buildSeed(NOW);
  assert.ok(records.length >= 6, "demo dashboard should not look empty");

  records.forEach(function (record) {
    assert.match(record.ticketId, /^BARB-[A-Z0-9]{3,12}$/);
    assert.ok(Core.isValidPhone(record.phone), "phone must be a valid Algerian number");
    assert.ok(record.phone.startsWith("055"), "seed phones use the demo 05500001xx range");
    assert.ok(Core.getService(record.serviceId), "service must exist in the catalogue");
    assert.ok(Core.getBarber(record.barberId), "barber must exist");
    assert.ok(Core.parseDateKey(record.date));
    assert.ok(record.date === TODAY || record.date === TOMORROW);
    assert.ok(Core.toMinutes(record.time) >= Core.CONFIG.openMinutes);
    assert.ok(Core.toMinutes(record.time) + record.duration <= Core.CONFIG.closeMinutes);
    assert.ok(Core.CONFIG.statuses.indexOf(record.status) !== -1);
    assert.equal(record.price, Core.getService(record.serviceId).price);
    assert.equal(record.duration, Core.getService(record.serviceId).duration);
  });

  const statuses = new Set(records.map(function (record) { return record.status; }));
  assert.ok(statuses.has("confirmed"));
  assert.ok(statuses.has("completed"));
  assert.ok(statuses.has("cancelled"));
});

test("seed never double-books the same barber", () => {
  const records = Demo.buildSeed(NOW).filter(function (record) {
    return record.status !== "cancelled";
  });

  for (let i = 0; i < records.length; i += 1) {
    for (let j = i + 1; j < records.length; j += 1) {
      const a = records[i];
      const b = records[j];
      if (a.barberId !== b.barberId) continue;
      assert.equal(overlaps(a, b), false, a.ticketId + " overlaps " + b.ticketId);
    }
  }
});

test("seed stays valid early and late in the day", () => {
  ["2026-06-15T07:30:00.000Z", "2026-06-15T19:45:00.000Z"].forEach(function (iso) {
    const records = Demo.buildSeed(new Date(iso));
    assert.ok(records.length >= 4, "still populated at " + iso);
    records.forEach(function (record) {
      if (record.status === "completed") {
        assert.ok(Core.toMinutes(record.time) + record.duration <= Core.currentMinutes(new Date(iso)));
      }
      if (record.status === "confirmed" && record.date === TODAY) {
        assert.ok(Core.toMinutes(record.time) > Core.currentMinutes(new Date(iso)));
      }
    });
  });
});

test("stats are derived from the dataset, not hard-coded", async () => {
  const demo = store();
  const bookings = await demo.ensureSeeded();
  const stats = Demo.buildStats(bookings, NOW);

  assert.equal(stats.total, bookings.length);
  assert.equal(stats.completed, bookings.filter(function (b) { return b.status === "completed"; }).length);
  assert.equal(stats.cancelled, bookings.filter(function (b) { return b.status === "cancelled"; }).length);
  assert.equal(
    stats.revenue,
    bookings.filter(function (b) { return b.status !== "cancelled"; })
      .reduce(function (sum, b) { return sum + b.price; }, 0)
  );
  assert.equal(stats.todayCount, bookings.filter(function (b) { return b.date === TODAY; }).length);
  assert.ok(stats.upcoming > 0);
  assert.ok(stats.availableBarbers > 0);
});

test("filters combine barber, status, today scope and free-text search", async () => {
  const demo = store();
  const bookings = await demo.ensureSeeded();

  const amine = Demo.filterBookings(bookings, { barberId: "amine" }, NOW);
  assert.ok(amine.length > 0);
  assert.ok(amine.every(function (b) { return b.barberId === "amine"; }));

  const completed = Demo.filterBookings(bookings, { status: "completed" }, NOW);
  assert.ok(completed.length > 0);
  assert.ok(completed.every(function (b) { return b.status === "completed"; }));

  const today = Demo.filterBookings(bookings, { date: "today" }, NOW);
  assert.ok(today.length > 0);
  assert.ok(today.every(function (b) { return b.date === TODAY; }));

  const byName = Demo.filterBookings(bookings, { query: "سفيان" }, NOW);
  assert.ok(byName.length > 0);
  assert.ok(byName.every(function (b) { return b.clientName.indexOf("سفيان") !== -1; }));

  const byPhone = Demo.filterBookings(bookings, { query: "0550000101" }, NOW);
  assert.ok(byPhone.length > 0);

  const byTicket = Demo.filterBookings(bookings, { query: bookings[0].ticketId.toLowerCase() }, NOW);
  assert.equal(byTicket.length, 1);

  assert.equal(Demo.filterBookings(bookings, { query: "لا يوجد" }, NOW).length, 0);
});

test("schedule marks available, booked, completed and cancelled slots", async () => {
  const demo = store();
  const bookings = await demo.ensureSeeded();
  const schedule = await demo.schedule(TODAY);

  assert.equal(schedule.length, Core.BARBERS.length);
  schedule.forEach(function (barber) {
    assert.equal(barber.slots.length, 24, "09:00–20:30 in 30-minute steps");
  });

  const states = new Set();
  schedule.forEach(function (barber) {
    barber.slots.forEach(function (slot) { states.add(slot.state); });
  });

  ["available", "completed", "cancelled"].forEach(function (state) {
    assert.ok(states.has(state), "schedule should contain " + state + " slots");
  });

  const bookedSlot = schedule
    .flatMap(function (barber) { return barber.slots; })
    .find(function (slot) { return slot.state === "confirmed"; });
  if (bookings.some(function (b) { return b.status === "confirmed" && b.date === TODAY; })) {
    assert.ok(bookedSlot, "confirmed bookings appear as booked slots");
  }
});

test("demo writes never touch the Phase 0 production key", async () => {
  const base = memoryStorage({ [PROD_KEY]: JSON.stringify([{ marker: "production" }]) });
  const demo = store(base);
  await demo.ensureSeeded();
  await demo.create({
    clientName: "أمين",
    phone: "0661234567",
    serviceId: "skin-fade",
    barberId: "amine",
    date: TOMORROW,
    time: "11:00"
  });

  assert.equal(base.getItem(PROD_KEY), JSON.stringify([{ marker: "production" }]));
  assert.ok(base.getItem(DEMO_KEY), "demo data is written to its own key");
  assert.ok(JSON.parse(base.getItem(DEMO_KEY)).length > 1);
});

test("a demo booking can be completed or cancelled and persists", async () => {
  const storage = memoryStorage();
  const demo = store(storage);

  const booking = await demo.create({
    clientName: "كريم",
    phone: "0771234567",
    serviceId: "coupe-simple",
    barberId: "bilal",
    date: TOMORROW,
    time: "11:30"
  });

  const completed = await demo.updateStatus(booking.ticketId, "completed");
  assert.equal(completed.status, "completed");

  const saved = await demo.list();
  assert.equal(saved.find(function (b) { return b.ticketId === booking.ticketId; }).status, "completed");

  await assert.rejects(demo.updateStatus(booking.ticketId, "hacked"), /STATUS_INVALID|حالة/);
  await assert.rejects(demo.updateStatus("BARB-NOPE00", "completed"), /BOOKING_NOT_FOUND|العثور/);
});

test("cancelling frees the slot for a new booking", async () => {
  const demo = store();
  const booking = await demo.create({
    clientName: "مهدي",
    phone: "0551234567",
    serviceId: "coupe-simple",
    barberId: "amine",
    date: TOMORROW,
    time: "09:00"
  });

  await demo.updateStatus(booking.ticketId, "cancelled");

  const replacement = await demo.create({
    clientName: "وليد",
    phone: "0661234567",
    serviceId: "skin-fade",
    barberId: "amine",
    date: TOMORROW,
    time: "09:00"
  });
  assert.equal(replacement.time, "09:00");
});

test("reset restores the original seeded dataset exactly", async () => {
  const storage = memoryStorage();
  const demo = store(storage);

  const initial = await demo.ensureSeeded();
  const baseline = JSON.stringify(initial);

  await demo.create({
    clientName: "أنيس",
    phone: "0555555555",
    serviceId: "hair-styling",
    barberId: "youssef",
    date: TOMORROW,
    time: "18:00"
  });
  assert.notEqual(JSON.stringify(await demo.list()), baseline);

  const restored = await demo.reset();
  assert.equal(JSON.stringify(restored), baseline);
  assert.equal(JSON.stringify(await demo.list()), baseline);
});

test("corrupted demo data is quarantined and reseeded, never crashing", async () => {
  const storage = memoryStorage({ [DEMO_KEY]: "{not json" });
  const demo = store(storage);

  const bookings = await demo.ensureSeeded();
  assert.ok(bookings.length >= 6);
  assert.ok(JSON.parse(storage.getItem(DEMO_KEY)).length >= 6);
  const backups = Array.from(storage._map.keys()).filter(function (key) {
    return key.indexOf(Demo.CONFIG.corruptPrefix) === 0;
  });
  assert.equal(backups.length, 1);
});

test("demo reports unavailable storage instead of faking success", async () => {
  const demo = Demo.createDemoStore({ storage: null, now: function () { return NOW; } });
  assert.equal(demo.isAvailable, false);
  await assert.rejects(demo.ensureSeeded(), /DEMO_STORAGE_UNAVAILABLE/);
  await assert.rejects(
    demo.create({
      clientName: "أمين",
      phone: "0551234567",
      serviceId: "coupe-simple",
      barberId: "amine",
      date: TOMORROW,
      time: "10:00"
    }),
    /DEMO_STORAGE_UNAVAILABLE/
  );
});

test("contact link is configurable and defaults to a placeholder", () => {
  assert.equal(typeof Demo.CONFIG.contactUrl, "string");
  assert.equal(Demo.CONFIG.contactUrl, "");
});
