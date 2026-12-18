// Bill reading rules, tested on SYNTHETIC sample texts written for these tests (not real bills).
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { parseBill, mainMonth, findDates } from '../web/lib/billparse.ts';
const TNB = `TENAGA NASIONAL BERHAD
Bil Elektrik / Electricity Bill
No. Akaun: 2200 1234 5678
Tarikh Bil: 05.04.2025
Tempoh Bil: 01.03.2025 - 31.03.2025
Bacaan Meter Semasa 45210 Bacaan Meter Sebelum 43200
Kadar 21.80 sen/kWh
Jumlah Penggunaan 2,010 kWh
Jumlah Perlu Dibayar RM 512.30`;
test('bill reader: TNB electricity bill (synthetic sample)', () => {
  const r = parseBill(TNB); assert.equal(r.kind, 'electricity'); assert.equal(r.grid_region, 'MY-PEN'); assert.equal(r.quantity, 2010); assert.equal(r.unit, 'kWh');
  assert.deepEqual(r.period, { from: '2025-03-01', to: '2025-03-31' }); assert.equal(r.reporting_month, '2025-03'); assert.equal(r.account, '220012345678'); assert.equal(r.amountRM, 512.3); assert.equal(r.confidence, 'high');
  assert.ok(!r.candidates.some((c) => c.value === 21.8 && c.score > 0), 'the tariff rate is not taken as usage');
});
test('bill reader: water bill, fuel receipt, period across two months', () => {
  const w = parseBill('Air Selangor\nAccount No: 1002003004\nBilling period 16 Feb 2026 to 15 Mac 2026\nConsumption 8.9 m³\nTotal Amount RM 12.40'); assert.equal(w.kind, 'water'); assert.equal(w.quantity, 8.9); assert.equal(w.unit, 'm3'); assert.equal(w.reporting_month, '2026-03');
  const f = parseBill('PETRONAS Station Jalan Ampang\nDate: 12/07/2025\nDynamic Diesel Euro 5\nQty 45.20 L\nTotal RM 97.18'); assert.equal(f.kind, 'fuel'); assert.equal(f.fuel_type, 'diesel'); assert.equal(f.quantity, 45.2); assert.equal(f.reporting_month, '2025-07');
  assert.equal(parseBill('Shell RON95 30.00 Litre 12-01-2026').fuel_type, 'petrol');
  assert.equal(mainMonth('2025-03-20', '2025-04-18'), '2025-04'); assert.equal(findDates('1 Mei 2025')[0].date, '2025-05-01');
});
test('bill reader: unknown documents get no guesses', () => {
  const r = parseBill('Hello world, nothing here'); assert.equal(r.kind, 'unknown'); assert.equal(r.quantity, null); assert.equal(r.confidence, 'low'); assert.match(r.notes.join(' '), /could not be recognised/);
});
