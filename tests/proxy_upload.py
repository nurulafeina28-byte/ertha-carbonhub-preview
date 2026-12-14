# Evidence upload of exactly the maximum size (10 MB) through the Next.js proxy -> API -> storage, using a mock-issued token.
import json, urllib.request, sys
base = f"http://127.0.0.1:{sys.argv[1] if len(sys.argv)>1 else 3055}"
tok = json.load(urllib.request.urlopen("http://127.0.0.1:54321/__mint?n=4"))["token"]; H = {"authorization": "Bearer " + tok}
def call(m, path, body=None, ct=None):
    req = urllib.request.Request(base + path, data=body, method=m, headers={**H, **({"content-type": ct} if ct else {})})
    try: r = urllib.request.urlopen(req); return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"null")
look = call("GET", "/api/lookups?org=aaaaaaaa-0000-0000-0000-000000000000")[1]
s, r = call("POST", "/api/records", json.dumps({"org_id": "aaaaaaaa-0000-0000-0000-000000000000", "period_id": look["periods"][0]["id"], "facility_id": look["facilities"][0]["id"], "category": "stationary", "fuel_type": "diesel", "quantity": 5, "unit": "L", "reporting_month": "2025-02", "asset_ref": "BIG"}).encode(), "application/json"); assert s == 201, (s, r)
big = b"%PDF-1.4" + b"0" * (10 * 1024 * 1024 - 8); s, r = call("POST", f"/api/records/{r['id']}/evidence?name=max.pdf", big); print("PASS 10 MB evidence upload through the proxy" if s == 201 else f"FAIL upload status {s} {r}")
s, r = call("POST", f"/api/records/{[x for x in [call('GET','/api/records?org=aaaaaaaa-0000-0000-0000-000000000000')[1]][0]][0]['id']}/evidence?name=too.pdf", big + b"1"); print("PASS 10 MB + 1 byte is refused" if s in (400, 413) else f"FAIL oversize status {s}")
