// k6 load test (PLAN 6.5): eight kinds of Demo Bank staff use Murshid at once against a database
// grown to 50,000 tasks and 100,000 ITSM records (docs/load/README.md). Every dashboard must
// answer in under 2 seconds at the 95th percentile.
//
//   pnpm load:amplify (on a murshid_load copy), then start the app against that copy:
//   SEED_PASSWORD=... k6 run --no-usage-report load/dashboards.js
//
// Options: BASE_URL (default http://localhost:3100), PEAK (virtual users at the plateau,
// default 50), HOLD (plateau length, default 3m), THINK (seconds between pages, default 1).
// Sign-in is rate limited (10 a minute per IP), so each persona signs in once, in setup(), and the
// virtual users share the eight sessions. Each virtual user stands for one person clicking
// through pages with a pause between them.
import { check, fail, sleep } from "k6";
import http from "k6/http";

const BASE = __ENV.BASE_URL || "http://localhost:3100";
const PASSWORD = __ENV.SEED_PASSWORD;
const PEAK = Number(__ENV.PEAK || 50);
const THINK = Number(__ENV.THINK || 1);

export const options = {
  scenarios: {
    staff: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "1m", target: PEAK },
        { duration: __ENV.HOLD || "3m", target: PEAK },
        { duration: "30s", target: 0 },
      ],
      gracefulRampDown: "30s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"],
    checks: ["rate>0.99"],
    "http_req_duration{kind:dashboard}": ["p(95)<2000"],
    "http_req_duration{kind:page}": ["p(95)<2000"],
    "http_req_duration{kind:api}": ["p(95)<1000"],
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
};

// "dashboard" pages aggregate across the whole tenant; "page" ones are lists and boards.
const D = "dashboard";
const P = "page";
const PERSONAS = [
  { email: "khalid.aldosari", role: "CCO", pages: [["/dashboard", D], ["/reports", D], ["/maturity", D], ["/benchmark", D], ["/approvals", P]] },
  { email: "majed.alomari", role: "PMO", pages: [["/dashboard", D], ["/tasks", P], ["/tasks?view=list", P], ["/tasks?view=gantt", P], ["/team", D], ["/roadmaps", P]] },
  { email: "abdullah.alharbi", role: "CIO", pages: [["/dashboard", D], ["/itsm", D], ["/itsm/kpis", D], ["/itsm/sla", D], ["/reports", D]] },
  { email: "mona.alhajri", role: "Service desk", pages: [["/itsm/incidents", P], ["/itsm/incidents?status=open", P], ["/itsm/requests", P], ["/my-work", P], ["/itsm", D]] },
  { email: "omar.alshehri", role: "Change manager", pages: [["/itsm/changes", P], ["/itsm/cab", P], ["/itsm/calendar", P], ["/itsm/kpis", D]] },
  { email: "lama.alsubaie", role: "Executor", pages: [["/my-work", P], ["/tasks?scope=mine", P], ["/evidence", P], ["/itsm/portal", P]] },
  { email: "hessa.aldawsari", role: "Auditor", pages: [["/admin/audit", P], ["/reports", D], ["/evidence", P]] },
  { email: "hind.alrashid", role: "Problem manager", pages: [["/itsm/problems", P], ["/maturity", D], ["/tasks?view=calendar", P]] },
];

export function setup() {
  if (!PASSWORD) fail("Set SEED_PASSWORD (the demo password from .env)");
  return PERSONAS.map((p) => {
    const email = `${p.email}@demobank.example`;
    const res = http.post(`${BASE}/api/auth/sign-in/email`, JSON.stringify({ email, password: PASSWORD }), {
      headers: { "Content-Type": "application/json", Origin: BASE },
    });
    if (res.status !== 200) fail(`sign-in failed for ${email}: ${res.status}`);
    const cookie = Object.entries(res.cookies)
      .map(([name, values]) => `${name}=${values[0].value}`)
      .join("; ");
    return { ...p, cookie };
  });
}

export default function (personas) {
  const persona = personas[(__VU - 1) % personas.length];
  const params = (kind, name) => ({ headers: { Cookie: persona.cookie }, tags: { kind, name, role: persona.role } });
  for (const [path, kind] of persona.pages) {
    const res = http.get(`${BASE}${path}`, params(kind, path));
    check(res, {
      "status 200": (r) => r.status === 200,
      "signed in": (r) => !r.url.includes("/sign-in"),
      "no missing messages": (r) => !String(r.body).includes("MISSING_MESSAGE"),
    });
    sleep(THINK * (0.5 + Math.random()));
  }
  const me = http.get(`${BASE}/api/v1/me`, params("api", "/api/v1/me"));
  check(me, { "api 200": (r) => r.status === 200 });
}
