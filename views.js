// HTML views for the VYRAIN platform (server-rendered, no client JS needed)
const SITE = process.env.SITE_URL || "https://vyrain.onrender.com";

const esc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const fmt = (d) => new Date(d).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

const LOGO = `<svg class="brand-mark" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="50" fill="currentColor"/><path class="brand-v" d="M24.08 31.99L40.70 63.33L56.52 31.99L51.20 31.99L41.36 51.25L31.23 31.99ZM69.98 31.99L61.43 46.25L55.73 36.41L52.80 42.20L57.64 50.49L57.64 62.21L63.69 62.21L63.69 51.95L75.75 31.99Z"/></svg>`;

function layout({ title, body, admin = false, wide = false, client = null, loggedOut = false }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} | VYRAIN</title>
<meta name="robots" content="${admin ? "noindex,nofollow" : "index,follow"}">
<link rel="icon" type="image/svg+xml" href="/static/logo.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap">
<link rel="stylesheet" href="/static/style.css">
</head>
<body>
<header class="top">
  <div class="wrap ${wide ? "wide" : ""} top-in">
    <a class="brand" href="${admin ? "/admin" : SITE}">${LOGO}<span>VYRAIN</span>${admin ? '<em class="tag">Admin</em>' : ""}</a>
    ${admin && loggedOut ? "" : admin ? `<form method="post" action="/admin/logout"><button class="btn btn-ghost btn-sm" type="submit">Log out</button></form>`
      : client ? `<nav class="nav"><a class="link" href="/dashboard">My requests</a><form method="post" action="/logout"><button class="btn btn-ghost btn-sm" type="submit">Log out</button></form></nav>`
      : `<a class="link" href="${SITE}">Back to website</a>`}
  </div>
</header>
<main class="wrap ${wide ? "wide" : ""}">${body}</main>
<footer class="foot"><div class="wrap ${wide ? "wide" : ""}">© ${new Date().getFullYear()} VYRAIN · Work smarter. Scale faster.</div></footer>
</body>
</html>`;
}

function field({ id, label, type = "text", values, errors, opt = false, textarea = false, max, placeholder = "", attrs = "" }) {
  const err = errors[id];
  const common = `class="input" id="f-${id}" name="${id}" maxlength="${max}" ${opt ? "" : "required"} ${err ? 'aria-invalid="true"' : ""} placeholder="${esc(placeholder)}" ${attrs}`;
  return `<div class="field ${textarea ? "full" : ""}">
    <label for="f-${id}">${esc(label)}${opt ? ' <span class="opt">Optional</span>' : ""}</label>
    ${textarea ? `<textarea ${common} rows="6">${esc(values[id])}</textarea>` : `<input type="${type}" ${common} value="${esc(values[id])}">`}
    ${err ? `<p class="err">${esc(err)}</p>` : ""}
  </div>`;
}

exports.signup = ({ values, errors }) => layout({
  title: "Create your account",
  body: `
  <section class="hero">
    <p class="eyebrow">Client platform</p>
    <h1>Tell us what's slowing you down.</h1>
    <p class="lead">Create your account, send the work you want automated, and follow every request from review to done.</p>
  </section>
  <div class="card">
    ${errors.form ? `<p class="alert">${esc(errors.form)}</p>` : ""}
    <form method="post" action="/signup" novalidate>
      <div class="grid">
        ${field({ id: "name", label: "Full name", values, errors, max: 100, attrs: 'autocomplete="name"' })}
        ${field({ id: "email", label: "Business email", type: "email", values, errors, max: 160, attrs: 'autocomplete="email" inputmode="email" autocapitalize="off" spellcheck="false"' })}
        ${field({ id: "company", label: "Company or business name", values, errors, max: 160, attrs: 'autocomplete="organization"' })}
        ${field({ id: "website", label: "Website", values, errors, opt: true, max: 200, placeholder: "yourbusiness.com", attrs: 'inputmode="url" autocapitalize="off" spellcheck="false"' })}
        <div class="full">${field({ id: "password", label: "Password", type: "password", values: {}, errors, max: 200, placeholder: "At least 8 characters", attrs: 'autocomplete="new-password" minlength="8"' })}</div>
      </div>
      <div class="hp" aria-hidden="true"><label for="f-hp">Leave this field empty</label><input id="f-hp" name="company_fax" type="text" tabindex="-1" autocomplete="off"></div>
      <button class="btn btn-primary btn-block" type="submit">Create account</button>
      <p class="note">Already have an account? <a class="link" href="/login">Log in</a></p>
    </form>
  </div>`,
});

exports.login = ({ email, error }) => layout({
  title: "Log in",
  body: `
  <div class="card narrow">
    <h1>Log in</h1>
    ${error ? `<p class="alert">${esc(error)}</p>` : ""}
    <form method="post" action="/login">
      <div class="field"><label for="f-email">Email</label><input class="input" id="f-email" type="email" name="email" value="${esc(email)}" autocomplete="email" autocapitalize="off" spellcheck="false" required></div>
      <div class="field"><label for="f-pw">Password</label><input class="input" id="f-pw" type="password" name="password" autocomplete="current-password" required></div>
      <button class="btn btn-primary btn-block" type="submit">Log in</button>
      <p class="note">New to VYRAIN? <a class="link" href="/signup">Create an account</a></p>
    </form>
  </div>`,
});

exports.requestForm = ({ client, values, errors, csrf }) => layout({
  title: "New automation request",
  client,
  body: `
  <p><a class="link" href="/dashboard">← My requests</a></p>
  <section class="hero">
    <h1>New automation request</h1>
    <p class="lead">Describe the work you want automated. We review every request and reply with a clear plan and next steps.</p>
  </section>
  <div class="card">
    ${errors.form ? `<p class="alert">${esc(errors.form)}</p>` : ""}
    <form method="post" action="/request" novalidate>
      <input type="hidden" name="_csrf" value="${esc(csrf)}">
      <div class="grid">
        ${field({ id: "requirements", label: "What do you want automated?", values, errors, textarea: true, max: 3000, placeholder: "Which tasks take up your team's time? Which tools do you use today?" })}
        <div class="full">${field({ id: "budget", label: "Estimated budget", values, errors, opt: true, max: 100, placeholder: "An approximate amount or range" })}</div>
      </div>
      <button class="btn btn-primary btn-block" type="submit">Send my request</button>
      <p class="note">Sent as ${esc(client.name)} · ${esc(client.company)}</p>
    </form>
  </div>`,
});

const STEPS = ["New", "In review", "In progress", "Done"];
const track = (status) => {
  if (status === "Closed") return `<p class="muted">This request is closed.</p>`;
  const at = STEPS.indexOf(status);
  return `<ol class="track">${STEPS.map((s, i) => `<li class="${i < at ? "past" : i === at ? "now" : ""}"><span></span>${esc(s === "New" ? "Received" : s)}</li>`).join("")}</ol>`;
};

exports.clientDashboard = ({ client, rows, sent }) => layout({
  title: "My requests",
  client,
  body: `
  <div class="head-row">
    <h1>My requests</h1>
    <a class="btn btn-primary" href="/request">New request</a>
  </div>
  ${/^VY-[0-9A-F]{6}$/.test(sent) ? `<p class="ok">Request ${esc(sent)} received. We'll review it and reply by email.</p>` : ""}
  ${rows.length ? `<div class="list">${rows.map((r) => `
    <a class="card item" href="/dashboard/requests/${r.id}">
      <div class="item-top"><strong>${esc(r.ref)}</strong>${pill(r.status)}</div>
      <p class="clip">${esc(r.requirements)}</p>
      <p class="muted small">Sent ${esc(fmt(r.created_at))} · Updated ${esc(fmt(r.updated_at))}</p>
    </a>`).join("")}</div>`
  : `<div class="card empty"><p>You haven't sent a request yet.</p><a class="btn btn-primary" href="/request">Send your first request</a></div>`}`,
});

exports.clientRequest = ({ client, r }) => layout({
  title: r.ref,
  client,
  body: `
  <p><a class="link" href="/dashboard">← My requests</a></p>
  <div class="head-row"><h1>${esc(r.ref)}</h1>${pill(r.status)}</div>
  <div class="card">
    ${track(r.status)}
    <h2>Your request</h2>
    <p class="pre">${esc(r.requirements)}</p>
    ${r.budget ? `<h2>Estimated budget</h2><p>${esc(r.budget)}</p>` : ""}
    <p class="muted small">Sent ${esc(fmt(r.created_at))} · Last updated ${esc(fmt(r.updated_at))}</p>
  </div>`,
});

exports.adminLogin = ({ error }) => layout({
  title: "Admin login",
  admin: true,
  loggedOut: true,
  body: `
  <div class="card narrow">
    <h1>Admin login</h1>
    ${error ? `<p class="alert">${esc(error)}</p>` : ""}
    <form method="post" action="/admin/login">
      <div class="field"><label for="f-pw">Password</label><input class="input" id="f-pw" type="password" name="password" autocomplete="current-password" required></div>
      <button class="btn btn-primary btn-block" type="submit">Log in</button>
    </form>
  </div>`,
});

const pill = (s) => `<span class="pill pill-${esc(s).toLowerCase().replace(/\s+/g, "-")}">${esc(s)}</span>`;

exports.adminList = ({ rows, counts, status, q, statuses }) => {
  const n = (s) => (counts.find((c) => c.status === s) || { n: 0 }).n;
  const total = counts.reduce((a, c) => a + c.n, 0);
  const tab = (s, label, count) => `<a class="tab ${status === s ? "on" : ""}" href="/admin${s ? "?status=" + encodeURIComponent(s) : ""}">${esc(label)} <b>${count}</b></a>`;
  return layout({
    title: "Requests",
    admin: true,
    wide: true,
    body: `
    <div class="head-row">
      <h1>Requests</h1>
      <form class="search" method="get" action="/admin">
        ${status ? `<input type="hidden" name="status" value="${esc(status)}">` : ""}
        <input class="input" type="search" name="q" value="${esc(q)}" placeholder="Search name, email, company or ref">
      </form>
    </div>
    <nav class="tabs">${tab("", "All", total)}${statuses.map((s) => tab(s, s, n(s))).join("")}</nav>
    ${rows.length ? `
    <div class="table-wrap"><table>
      <thead><tr><th>Ref</th><th>Received</th><th>Client</th><th>Company</th><th>Request</th><th>Status</th></tr></thead>
      <tbody>${rows.map((r) => `
        <tr onclick="location.href='/admin/requests/${r.id}'">
          <td><a href="/admin/requests/${r.id}">${esc(r.ref)}</a></td>
          <td class="muted">${esc(fmt(r.created_at))}</td>
          <td>${esc(r.name)}<div class="muted small">${esc(r.email)}</div></td>
          <td>${esc(r.company)}</td>
          <td class="clip">${esc(r.requirements)}</td>
          <td>${pill(r.status)}</td>
        </tr>`).join("")}
      </tbody>
    </table></div>` : `<div class="card empty"><p>No requests ${status || q ? "match this view" : "yet"}.</p></div>`}`,
  });
};

exports.adminDetail = ({ r, statuses, csrf, saved }) => layout({
  title: r.ref,
  admin: true,
  wide: true,
  body: `
  <p><a class="link" href="/admin">← All requests</a></p>
  <div class="head-row"><h1>${esc(r.ref)} · ${esc(r.company)}</h1>${pill(r.status)}</div>
  ${saved ? `<p class="ok">Saved.</p>` : ""}
  <div class="detail">
    <div class="card">
      <dl class="facts">
        <div><dt>Name</dt><dd>${esc(r.name)}</dd></div>
        <div><dt>Email</dt><dd><a class="link" href="mailto:${esc(r.email)}?subject=${encodeURIComponent("Your VYRAIN request " + r.ref)}">${esc(r.email)}</a></dd></div>
        <div><dt>Company</dt><dd>${esc(r.company)}</dd></div>
        <div><dt>Website</dt><dd>${r.website ? esc(r.website) : '<span class="muted">Not given</span>'}</dd></div>
        <div><dt>Budget</dt><dd>${r.budget ? esc(r.budget) : '<span class="muted">Not given</span>'}</dd></div>
        <div><dt>Received</dt><dd>${esc(fmt(r.created_at))}</dd></div>
      </dl>
      <h2>What they want automated</h2>
      <p class="pre">${esc(r.requirements)}</p>
    </div>
    <form class="card" method="post" action="/admin/requests/${r.id}">
      <input type="hidden" name="_csrf" value="${esc(csrf)}">
      <div class="field"><label for="f-status">Status</label>
        <select class="input" id="f-status" name="status">${statuses.map((s) => `<option ${s === r.status ? "selected" : ""}>${esc(s)}</option>`).join("")}</select>
      </div>
      <div class="field"><label for="f-note">Private note</label>
        <textarea class="input" id="f-note" name="admin_note" rows="7" placeholder="Only you see this">${esc(r.admin_note)}</textarea>
      </div>
      <button class="btn btn-primary btn-block" type="submit">Save</button>
      <p class="note">Last updated ${esc(fmt(r.updated_at))}</p>
    </form>
  </div>`,
});

exports.notFound = () => layout({ title: "Not found", body: `<div class="card done"><h1>Page not found</h1><a class="btn btn-ghost" href="/dashboard">Go to my requests</a></div>` });

exports.settingUp = () => layout({ title: "Setting up", body: `<div class="card done"><h1>We're setting things up</h1><p class="lead">The VYRAIN client platform will be ready shortly. Please check back soon.</p></div>` });
