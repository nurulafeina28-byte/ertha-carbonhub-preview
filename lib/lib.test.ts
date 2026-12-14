import { test } from 'node:test'; import assert from 'node:assert/strict'; import { SignJWT } from 'jose';
import { parseCsv, toObjects, toCsv, safeCell, toXlsx, parseXlsx, templateCsv } from './io.ts'; import { validateEvidence } from './files.ts'; import { checkRecord } from './quality.ts'; import { makeVerifier } from './auth.ts';
test('csv parse handles quotes/newlines/BOM', () => assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x,1","he said ""hi"""\n'), [['a', 'b'], ['x,1', 'he said "hi"']]));
test('template parses back with required columns', () => { const o = toObjects(parseCsv(templateCsv())); assert.equal(o.length, 3); assert.equal(o[0].fuel_type, 'diesel'); assert.equal(o[1].scope, '2'); assert.equal(o[2].category, 'cat6'); });
test('missing required columns rejected', () => assert.throws(() => toObjects([['facility', 'quantity'], ['a', '1']]), /Missing required/));
test('export neutralises formula injection', () => { assert.equal(safeCell('=HYPERLINK("x")'), `'=HYPERLINK("x")`); assert.equal(safeCell('@SUM(A1)'), `'@SUM(A1)`); assert.equal(safeCell('Plant 1'), 'Plant 1'); assert.match(toCsv(['a'], [['=1+1']]), /'=1\+1/); });
test('xlsx round trip', async () => { const b = await toXlsx(['m', 'q'], [['2025-01', 5]]); const r = await parseXlsx(b); assert.deepEqual(r[0], ['m', 'q']); assert.equal(r[1][1], '5'); });
test('evidence validation: magic numbers, size, type', () => {
  assert.equal(validateEvidence('a.pdf', Buffer.from('%PDF-1.4')).mime, 'application/pdf');
  assert.throws(() => validateEvidence('a.pdf', Buffer.from('MZ-this-is-an-exe')), /does not match/); assert.throws(() => validateEvidence('a.exe', Buffer.from('x')), /Allowed/);
  assert.throws(() => validateEvidence('a.csv', Buffer.from([65, 0, 66])), /does not match/); assert.throws(() => validateEvidence('a.pdf', Buffer.alloc(0)), /Empty/);
  assert.throws(() => validateEvidence('a.pdf', Buffer.concat([Buffer.from('%PDF'), Buffer.alloc(10 * 1024 * 1024)])), /too large/);
});
test('quality flags', () => {
  const r = { id: '1', category: 'mobile', fuel_type: 'diesel', quantity: 1000, status: 'submitted', illustrative: true };
  const q = checkRecord(r, [], 0, [100, 110, 90]); const codes = q.flags.map((x) => x.code);
  for (const c of ['NO_EVIDENCE', 'MISSING_DESCRIPTION', 'MISSING_DEPARTMENT', 'MISSING_ASSET_REF', 'QUANTITY_OUTLIER', 'ILLUSTRATIVE_FACTOR']) assert.ok(codes.includes(c), c);
  const ok = checkRecord({ ...r, quantity: 100, description: 'x', department_id: 'd', asset_ref: 'V1', illustrative: false }, [{ sha256: 'h' }], 0, [100, 110, 90]); assert.equal(ok.score, 100);
  assert.ok(checkRecord({ ...r, description: 'x', department_id: 'd', asset_ref: 'v' }, [{ sha256: 'h' }], 2, []).flags.some((x) => x.code === 'EVIDENCE_REUSED'));
});
test('token verification: valid, expired, wrong key, wrong audience, anon, service_role, alg none', async () => {
  const secret = 'test-secret-test-secret-test-secret-123'; const verify = makeVerifier({ SUPABASE_JWT_SECRET: secret, SUPABASE_URL: 'https://x.supabase.co' });
  const sub = '00000000-0000-0000-0000-000000000004', key = new TextEncoder().encode(secret);
  const mk = (claims: any, k = key, exp = '1h', aud = 'authenticated') => new SignJWT({ role: 'authenticated', ...claims }).setProtectedHeader({ alg: 'HS256' }).setSubject(claims.sub ?? sub).setAudience(aud).setIssuer('https://x.supabase.co/auth/v1').setIssuedAt().setExpirationTime(exp).sign(k);
  assert.equal((await verify(await mk({}))).id, sub);
  await assert.rejects(verify(await mk({}, key, '-1h'))); await assert.rejects(verify(await mk({}, new TextEncoder().encode('another-secret-another-secret-12345')))); await assert.rejects(verify(await mk({}, key, '1h', 'wrong')));
  await assert.rejects(verify(await mk({ role: 'service_role' }))); await assert.rejects(verify(await mk({ is_anonymous: true }))); await assert.rejects(verify(await mk({ sub: 'not-a-uuid' })));
  await assert.rejects(verify(undefined)); await assert.rejects(verify('eyJhbGciOiJub25lIn0.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDQifQ.'));
  assert.throws(() => makeVerifier({}), /refusing to start/);
});
