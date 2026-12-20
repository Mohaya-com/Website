// k6 smoke test for the ITSM module (PLAN 4.11): a few users browse the ITSM pages for a minute
// against seeded Demo Bank data. Not a load test (that is Phase 6.5): it checks that the pages
// answer under light concurrency and records a first baseline.
//
//   pnpm build && pnpm start:web        # a production server on :3100, seeded with pnpm db:reset
//   SEED_PASSWORD=... k6 run --no-usage-report load/itsm-smoke.js
//
// k6 is open source (https://k6.io, AGPL-3.0) and runs locally; nothing is sent anywhere with
// --no-usage-report. Results of each run are kept in docs/load/.
//
// Options: BASE_URL (default http://localhost:3100), VUS (default 5), DURATION (default 1m).
// Sign-in is rate limited (10 a minute per IP), so each user signs in once, in setup().
import { check, fail, group } from "k6";
import http from "k6/http";

const BASE = __ENV.BASE_URL || "http://localhost:3100";
const PASSWORD = __ENV.SEED_PASSWORD;

export const options = {
  vus: Number(__ENV.VUS || 5),
  duration: __ENV.DURATION || "1m",
  thresholds: {
    http_req_failed: ["rate<0.01"],
    "http_req_duration{kind:page}": ["p(95)<2000"],
    "http_req_duration{kind:api}": ["p(95)<1000"],
    checks: ["rate>0.99"],
  },
};

// Demo Bank people without MFA, each with a different view of ITSM.
const USERS = [
  { email: "abdullah.alharbi@demobank.example", pages: ["/itsm", "/itsm/kpis", "/itsm/sla", "/itsm/changes", "/itsm/problems"] },
  { email: "mona.alhajri@demobank.example", pages: ["/itsm/incidents", "/itsm/incidents?status=open", "/itsm/requests", "/itsm/kb", "/itsm/cmdb"] },
  { email: "omar.alshehri@demobank.example", pages: ["/itsm/changes", "/itsm/cab", "/itsm/calendar", "/itsm/patches", "/itsm/releases"] },
  { email: "lama.alsubaie@demobank.example", pages: ["/itsm/portal", "/itsm/catalog", "/dashboard"] },
];

export function setup() {
  if (!PASSWORD) fail("Set SEED_PASSWORD (the demo password from .env)");
  return USERS.map((u) => {
    const res = http.post(`${BASE}/api/auth/sign-in/email`, JSON.stringify({ email: u.email, password: PASSWORD }), {
      headers: { "Content-Type": "application/json", Origin: BASE },
    });
    if (res.status !== 200) fail(`sign-in failed for ${u.email}: ${res.status}`);
    const cookies = Object.entries(res.cookies)
      .map(([name, values]) => `${name}=${values[0].value}`)
      .join("; ");
    return { ...u, cookie: cookies };
  });
}

export default function (users) {
  const user = users[(__VU - 1) % users.length];
  const headers = { Cookie: user.cookie };
  group(user.email.split("@")[0], () => {
    for (const path of user.pages) {
      const res = http.get(`${BASE}${path}`, { headers, redirects: 0, tags: { kind: "page", name: path } });
      check(res, {
        "page 200": (r) => r.status === 200,
        "no missing messages": (r) => !String(r.body).includes("MISSING_MESSAGE"),
      });
    }
    const me = http.get(`${BASE}/api/v1/me`, { headers, tags: { kind: "api", name: "/api/v1/me" } });
    check(me, { "api 200": (r) => r.status === 200 });
  });
}
