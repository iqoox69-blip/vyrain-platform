// VYRAIN client platform
// Client accounts + automation requests with status tracking, and an admin dashboard.
const express = require("express");
const crypto = require("crypto");
const path = require("path");
const { Pool } = require("pg");
const v = require("./views");

const PORT = process.env.PORT || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
let SESSION_SECRET = process.env.SESSION_SECRET || ""; // else loaded from (or created in) the database
let ready = false;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || undefined,
  ssl: process.env.DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
});

const STATUSES = ["New", "In review", "In progress", "Done", "Closed"];

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS clients (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      company TEXT NOT NULL,
      website TEXT,
      password_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS requests (
      id SERIAL PRIMARY KEY,
      ref TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      company TEXT NOT NULL,
      website TEXT,
      requirements TEXT NOT NULL,
      budget TEXT,
      status TEXT NOT NULL DEFAULT 'New',
      admin_note TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await pool.query(`ALTER TABLE requests ADD COLUMN IF NOT EXISTS client_id INTEGER REFERENCES clients(id)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
  if (!SESSION_SECRET) {
    await pool.query(`INSERT INTO settings (key,value) VALUES ('session_secret',$1) ON CONFLICT (key) DO NOTHING`, [crypto.randomBytes(32).toString("hex")]);
    SESSION_SECRET = (await pool.query(`SELECT value FROM settings WHERE key='session_secret'`)).rows[0].value;
  }
}

// ---------- passwords (scrypt) ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString("hex");
  const h = crypto.scryptSync(pw, salt, 64).toString("hex");
  return salt + ":" + h;
}
function checkPassword(pw, stored) {
  const [salt, h] = (stored || "").split(":");
  if (!salt || !h) return false;
  const test = crypto.scryptSync(pw, salt, 64);
  const good = Buffer.from(h, "hex");
  return test.length === good.length && crypto.timingSafeEqual(test, good);
}

// ---------- signed cookie session (admin) ----------
function sign(val) {
  return crypto.createHmac("sha256", SESSION_SECRET).update(val).digest("hex");
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || "").split(";").forEach((c) => {
    const i = c.indexOf("=");
    if (i > 0) out[c.slice(0, i).trim()] = decodeURIComponent(c.slice(i + 1).trim());
  });
  return out;
}
function isAdmin(req) {
  const c = parseCookies(req).vy_admin;
  if (!c) return false;
  const [exp, sig] = c.split(".");
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign("admin:" + exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
function setAdminCookie(res) {
  const exp = String(Date.now() + 1000 * 60 * 60 * 12);
  const val = exp + "." + sign("admin:" + exp);
  res.setHeader("Set-Cookie", `vy_admin=${encodeURIComponent(val)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=43200${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
}
function requireAdmin(req, res, next) {
  if (isAdmin(req)) return next();
  res.redirect("/admin/login");
}

// client session: vy_client = id.exp.sig
function clientId(req) {
  const c = parseCookies(req).vy_client;
  if (!c) return 0;
  const [id, exp, sig] = c.split(".");
  if (!id || !exp || !sig || Number(exp) < Date.now()) return 0;
  const good = sign("client:" + id + ":" + exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good)) ? Number(id) : 0;
}
function setClientCookie(res, id) {
  const exp = String(Date.now() + 1000 * 60 * 60 * 24 * 30);
  const val = id + "." + exp + "." + sign("client:" + id + ":" + exp);
  res.setHeader("Set-Cookie", `vy_client=${encodeURIComponent(val)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000${process.env.NODE_ENV === "production" ? "; Secure" : ""}`);
}
function requireClient(req, res, next) {
  const id = clientId(req);
  if (!id) return res.redirect("/login");
  pool.query(`SELECT id,name,email,company,website FROM clients WHERE id=$1`, [id])
    .then(({ rows }) => {
      if (!rows[0]) return res.redirect("/login");
      req.client = rows[0];
      next();
    })
    .catch(next);
}
function clientCsrf(req) {
  return sign("ccsrf:" + (parseCookies(req).vy_client || ""));
}

// CSRF token tied to admin session for admin forms
function csrf(req) {
  return sign("csrf:" + (parseCookies(req).vy_admin || ""));
}

// ---------- simple rate limit for public form ----------
const hits = new Map();
function rateLimited(ip, max = 10) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < 60 * 60 * 1000);
  list.push(now);
  hits.set(ip, list);
  return list.length > max;
}

const app = express();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
app.set("trust proxy", true);
app.use(express.urlencoded({ extended: false, limit: "50kb" }));
app.use("/static", express.static(path.join(__dirname, "public"), { maxAge: "1h" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  next();
});

app.get("/healthz", (req, res) => res.send("ok"));
app.use((req, res, next) => {
  if (ready || req.path.startsWith("/static")) return next();
  res.status(503).send(v.settingUp());
});

// ---------- public: client accounts ----------
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const tidy = (x, n) => String(x || "").trim().slice(0, n);

app.get("/", (req, res) => res.redirect(clientId(req) ? "/dashboard" : "/signup"));

app.get("/signup", (req, res) => {
  if (clientId(req)) return res.redirect("/dashboard");
  res.send(v.signup({ values: {}, errors: {} }));
});

app.post("/signup", wrap(async (req, res) => {
  const b = req.body || {};
  if (b.company_fax) return res.redirect(303, "/signup"); // honeypot
  const values = { name: tidy(b.name, 100), email: tidy(b.email, 160).toLowerCase(), company: tidy(b.company, 160), website: tidy(b.website, 200) };
  const pw = String(b.password || "");
  const errors = {};
  if (!values.name) errors.name = "Enter your full name.";
  if (!EMAIL_RE.test(values.email)) errors.email = "Enter a valid email address.";
  if (!values.company) errors.company = "Enter your company or business name.";
  if (pw.length < 8 || pw.length > 200) errors.password = "Use at least 8 characters.";
  if (Object.keys(errors).length) return res.status(400).send(v.signup({ values, errors }));
  if (rateLimited("signup:" + req.ip, 10)) return res.status(429).send(v.signup({ values, errors: { form: "Too many attempts. Please try again later." } }));
  try {
    const { rows } = await pool.query(
      `INSERT INTO clients (name,email,company,website,password_hash) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (email) DO NOTHING RETURNING id`,
      [values.name, values.email, values.company, values.website || null, hashPassword(pw)]);
    if (!rows[0]) return res.status(400).send(v.signup({ values, errors: { email: "An account with this email already exists. Log in instead." } }));
    setClientCookie(res, rows[0].id);
    res.redirect(303, "/request");
  } catch (e) {
    console.error(e);
    res.status(500).send(v.signup({ values, errors: { form: "Something went wrong. Please try again." } }));
  }
}));

app.get("/login", (req, res) => {
  if (clientId(req)) return res.redirect("/dashboard");
  res.send(v.login({ email: "", error: "" }));
});

app.post("/login", wrap(async (req, res) => {
  const email = tidy(req.body && req.body.email, 160).toLowerCase();
  const pw = String((req.body && req.body.password) || "");
  if (rateLimited("login:" + req.ip, 20)) return res.status(429).send(v.login({ email, error: "Too many attempts. Please try again later." }));
  const { rows } = await pool.query(`SELECT id,password_hash FROM clients WHERE email=$1`, [email]);
  if (!rows[0] || !checkPassword(pw, rows[0].password_hash)) return res.status(401).send(v.login({ email, error: "Wrong email or password." }));
  setClientCookie(res, rows[0].id);
  res.redirect(303, "/dashboard");
}));

app.post("/logout", (req, res) => {
  res.setHeader("Set-Cookie", "vy_client=; HttpOnly; Path=/; Max-Age=0");
  res.redirect(303, "/login");
});

app.get("/dashboard", requireClient, wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT * FROM requests WHERE client_id=$1 ORDER BY created_at DESC`, [req.client.id]);
  res.send(v.clientDashboard({ client: req.client, rows, sent: req.query.sent || "" }));
}));

app.get("/dashboard/requests/:id", requireClient, wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT * FROM requests WHERE id=$1 AND client_id=$2`, [Number(req.params.id) || 0, req.client.id]);
  if (!rows[0]) return res.status(404).send(v.notFound());
  res.send(v.clientRequest({ client: req.client, r: rows[0] }));
}));

app.get("/request", requireClient, (req, res) => res.send(v.requestForm({ client: req.client, values: {}, errors: {}, csrf: clientCsrf(req) })));

app.post("/request", requireClient, wrap(async (req, res) => {
  const b = req.body || {};
  if (b._csrf !== clientCsrf(req)) return res.status(403).send("Forbidden");
  const values = { requirements: tidy(b.requirements, 3000), budget: tidy(b.budget, 100) };
  const errors = {};
  if (values.requirements.length < 10) errors.requirements = "Tell us a little more about the work you want automated.";
  const csrfTok = clientCsrf(req);
  if (Object.keys(errors).length) return res.status(400).send(v.requestForm({ client: req.client, values, errors, csrf: csrfTok }));
  if (rateLimited("req:" + req.client.id, 10)) return res.status(429).send(v.requestForm({ client: req.client, values, errors: { form: "Too many requests. Please try again later." }, csrf: csrfTok }));
  const ref = "VY-" + crypto.randomBytes(3).toString("hex").toUpperCase();
  const c = req.client;
  try {
    await pool.query(
      `INSERT INTO requests (ref,client_id,name,email,company,website,requirements,budget) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [ref, c.id, c.name, c.email, c.company, c.website, values.requirements, values.budget || null]);
    res.redirect(303, "/dashboard?sent=" + ref);
  } catch (e) {
    console.error(e);
    res.status(500).send(v.requestForm({ client: c, values, errors: { form: "Something went wrong. Please try again." }, csrf: csrfTok }));
  }
}));

// ---------- admin ----------
app.get("/admin/login", (req, res) => res.send(v.adminLogin({ error: ADMIN_PASSWORD ? "" : "Admin password is not set yet." })));

app.post("/admin/login", (req, res) => {
  const p = (req.body && req.body.password) || "";
  const ok = ADMIN_PASSWORD && p.length === ADMIN_PASSWORD.length &&
    crypto.timingSafeEqual(Buffer.from(p), Buffer.from(ADMIN_PASSWORD));
  if (!ok) return res.status(401).send(v.adminLogin({ error: "Wrong password." }));
  setAdminCookie(res);
  res.redirect(303, "/admin");
});

app.post("/admin/logout", (req, res) => {
  res.setHeader("Set-Cookie", "vy_admin=; HttpOnly; Path=/; Max-Age=0");
  res.redirect(303, "/admin/login");
});

app.get("/admin", requireAdmin, wrap(async (req, res) => {
  const status = STATUSES.includes(req.query.status) ? req.query.status : "";
  const q = (req.query.q || "").trim().slice(0, 100);
  const where = [];
  const params = [];
  if (status) { params.push(status); where.push(`status = $${params.length}`); }
  if (q) { params.push("%" + q + "%"); where.push(`(name ILIKE $${params.length} OR email ILIKE $${params.length} OR company ILIKE $${params.length} OR ref ILIKE $${params.length})`); }
  const { rows } = await pool.query(
    `SELECT * FROM requests ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY created_at DESC LIMIT 500`, params);
  const counts = (await pool.query(`SELECT status, count(*)::int n FROM requests GROUP BY status`)).rows;
  res.send(v.adminList({ rows, counts, status, q, statuses: STATUSES }));
}));

app.get("/admin/requests/:id", requireAdmin, wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT * FROM requests WHERE id = $1`, [Number(req.params.id) || 0]);
  if (!rows[0]) return res.status(404).send(v.notFound());
  res.send(v.adminDetail({ r: rows[0], statuses: STATUSES, csrf: csrf(req), saved: req.query.saved === "1" }));
}));

app.post("/admin/requests/:id", requireAdmin, wrap(async (req, res) => {
  if ((req.body && req.body._csrf) !== csrf(req)) return res.status(403).send("Forbidden");
  const status = STATUSES.includes(req.body.status) ? req.body.status : "New";
  const note = (req.body.admin_note || "").slice(0, 5000);
  const id = Number(req.params.id) || 0;
  await pool.query(`UPDATE requests SET status=$1, admin_note=$2, updated_at=now() WHERE id=$3`, [status, note || null, id]);
  res.redirect(303, `/admin/requests/${id}?saved=1`);
}));

app.use((req, res) => res.status(404).send(v.notFound()));
app.use((err, req, res, next) => { console.error(err); res.status(500).send("Server error"); });

app.listen(PORT, () => console.log("VYRAIN platform on :" + PORT));

// Keep awake: Render's free plan sleeps after 15 minutes without inbound traffic.
// Ping our own public address every 10 minutes (Render sets RENDER_EXTERNAL_URL).
const SELF_URL = process.env.RENDER_EXTERNAL_URL;
if (SELF_URL) {
  const ping = () => fetch(SELF_URL + "/healthz", { signal: AbortSignal.timeout(30000) })
    .then((r) => { if (!r.ok) console.error("Keep-awake ping got " + r.status); })
    .catch((e) => console.error("Keep-awake ping failed:", e.message));
  setTimeout(ping, 60 * 1000);
  setInterval(ping, 10 * 60 * 1000);
  console.log("Keep-awake ping every 10 minutes");
}
(async function connect() {
  if (!process.env.DATABASE_URL) return console.error("DATABASE_URL is not set: add it in Render > Environment");
  for (;;) {
    try { await migrate(); ready = true; return console.log("Database ready"); }
    catch (e) { console.error("Database not ready:", e.message); await new Promise((r) => setTimeout(r, 15000)); }
  }
})();
