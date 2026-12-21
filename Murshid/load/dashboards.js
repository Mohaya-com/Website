// k6 load test (PLAN 6.5): eight kinds of Demo Bank staff use Murshid at once against a database
// grown to 50,000 tasks and 100,000 ITSM records (docs/load/README.md). Every dashboard must
// answer in under 2 seconds at the 95th percentile.
//
//   pnpm load:amplify (on a murshid_load copy), then start the app against that copy:
//   SEED_PASSWORD=... k6 run --no-usage-report load/dashboards.js
//
// Options: BASE_URL (default http://localhost:3100) or BASE_URLS (several, comma-separated), PEAK
// (virtual users at the plateau, default 50), HOLD (plateau length, default 3m), THINK (seconds
// between pages, default 1).
// Sign-in is rate limited (10 a minute per IP), so each persona signs in once, in setup(), and the
// virtual users share the eight sessions. Each virtual user stands for one person clicking
// through pages with a pause between them.
import { check, fail, sleep } from "k6";
import http from "k6/http";

// BASE_URLS (comma-separated) spreads the virtual users over several web processes, as replicas
// behind a load balancer would share them; sessions live in the database, so any process serves any.
const BASES = (__ENV.BASE_URLS || __ENV.BASE_URL || "http://localhost:3100").split(",").map((u) => u.trim());
const BASE = BASES[0];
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
  setupTimeout: "3m",
};

// "dashboard" pages aggregate across the whole tenant; "page" ones are lists and boards.
const D = "dashboard";
const P = "page";
const PERSONAS = [
  { email: "khalid.aldosari", role: "CCO", pages: [["/dashboard", D], ["/reports", D], ["/maturity", D], ["/benchmark", D], ["/approvals", P]] },
  { email: "majed.alomari", role: "PMO", pages: [["/dashboard", D], ["/tasks", P], ["/tasks?view=list", P], ["/tasks?view=gantt", P], ["/team", D], ["/roadmaps", P]] },
  { email: "abdullah.alharbi", role: "CIO", pages: [["/dashboard", D], ["/itsm", D], ["/itsm/kpis", D], ["/itsm/sla", D], ["/reports", D]] },
  { email: "mona.alhajri", role: "Service desk", pages: [["/itsm/incidents", P], ["/itsm/incidents?status=open", P], ["/itsm/requests", P], ["/my-work", P], ["/itsm", D]] },
  { email: "omar.alshehri", role: "Change manager", pages: [["/itsm/changes", P], ["/itsm/cab", P], ["/itsm/calendar", P], ["/itsm/releases", P]] },
  { email: "lama.alsubaie", role: "Executor", pages: [["/my-work", P], ["/tasks?scope=mine", P], ["/evidence", P], ["/itsm/portal", P]] },
  { email: "hessa.aldawsari", role: "Auditor", pages: [["/admin/audit", P], ["/reports", D], ["/evidence", P]] },
  { email: "hind.alrashid", role: "Problem manager", pages: [["/itsm/problems", P], ["/maturity", D], ["/tasks?view=calendar", P]] },
];

export function setup() {
  if (!PASSWORD) fail("Set SEED_PASSWORD (the demo password from .env)");
  return PERSONAS.map((p) => {
    const email = `${p.email}@demobank.example`;
    let res;
    // The sign-in limit answers 429 with retry-after: wait it out, as a person would.
    for (let attempt = 0; attempt < 8; attempt++) {
      res = http.post(`${BASE}/api/auth/sign-in/email`, JSON.stringify({ email, password: PASSWORD }), {
        headers: { "Content-Type": "application/json", Origin: BASE },
      });
      if (res.status !== 429) break;
      sleep(Number(res.headers["Retry-After"] || res.headers["X-Retry-After"] || 10) + 1);
    }
    if (res.status !== 200) fail(`sign-in failed for ${email}: ${res.status}`);
    const cookie = Object.entries(res.cookies)
      .map(([name, values]) => `${name}=${values[0].value}`)
      .join("; ");
    return { ...p, cookie };
  });
}

export default function (personas) {
  const persona = personas[(__VU - 1) % personas.length];
  const base = BASES[Math.floor((__VU - 1) / personas.length) % BASES.length];
  const params = (kind, name) => ({ headers: { Cookie: persona.cookie }, tags: { kind, name, role: persona.role } });
  for (const [path, kind] of persona.pages) {
    const res = http.get(`${base}${path}`, params(kind, path));
    check(res, {
      "status 200": (r) => r.status === 200,
      // No redirect to sign-in, /forbidden or tenant selection: the persona sees the page it asked for.
      "the page asked for": (r) => r.url.replace(/^https?:\/\/[^/]+/, "").split("?")[0] === path.split("?")[0],
      "no missing messages": (r) => !String(r.body).includes("MISSING_MESSAGE"),
    });
    sleep(THINK * (0.5 + Math.random()));
  }
  const me = http.get(`${base}/api/v1/me`, params("api", "/api/v1/me"));
  check(me, { "api 200": (r) => r.status === 200 });
}
