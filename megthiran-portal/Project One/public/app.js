const app = document.getElementById("app");
let domains = [], data;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
async function api(url, body) {
  const res = await fetch("/api/" + url, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error);
  return out;
}
const input = (label, name, type = "text", required = "required") => `<label>${label}<input name="${name}" type="${type}" ${required}></label>`;
const options = (list, selected) => list.map(([v, t]) => `<option value="${esc(v)}" ${v == selected ? "selected" : ""}>${esc(t)}</option>`).join("");
const select = (label, name, list, selected) => `<label>${label}<select name="${name}">${options(list, selected)}</select></label>`;
const pairs = list => list.map(x => [x, x]);
const form = (action, fields, button) => `<form data-action="${action}">${fields}<button>${button}</button></form>`;
const box = (title, html) => `<section class="box"><h2>${title}</h2>${html}</section>`;
const progress = id => {
  const t = data.tasks.filter(x => x.intern_id === id), done = t.filter(x => x.status === "Approved").length;
  return `<progress max="${t.length || 1}" value="${done}" aria-label="Progress"></progress><small>${done} of ${t.length} tasks approved</small>`;
};
function authPage(register) {
  app.innerHTML = `<div class="box auth"><h1>Megthiran Internship Portal</h1><h2>${register ? "Intern registration" : "Sign in"}</h2>
    ${form(register ? "register" : "login", (register ? input("Full name", "name") + select("Domain", "domain", pairs(domains)) : "") +
      input("Email", "email", "email") + input("Password (8+ characters)", "password", "password"), register ? "Register" : "Sign in")}
    <button class="link">${register ? "I already have an account" : "New intern? Register"}</button></div><p id="msg" role="status"></p>`;
  app.querySelector(".link").onclick = () => authPage(!register);
}
function taskRow(t) {
  const open = data.me.role === "intern" && ["Assigned", "Changes requested"].includes(t.status);
  const review = data.me.role !== "intern" && t.status === "Submitted";
  return `<div class="row"><div><b>${esc(t.title)}</b> <span class="tag">${t.status}</span><br>
    <small>${esc(t.intern)}, due ${esc(t.due)}</small>
    ${t.link ? `<br><a href="${esc(t.link)}" target="_blank" rel="noopener noreferrer">Open submission</a> ${esc(t.note)}` : ""}
    ${t.feedback ? `<br>Feedback: ${esc(t.feedback)}` : ""}</div>
    ${open ? form("submit", `<input type="hidden" name="id" value="${t.id}">` + input("GitHub or Drive link", "link", "url") + input("Note", "note", "text", ""), "Submit task") : ""}
    ${review ? form("review", `<input type="hidden" name="id" value="${t.id}">` + select("Decision", "status", pairs(["Approved", "Changes requested"])) + input("Feedback", "feedback", "text", ""), "Save review") : ""}</div>`;
}
function internRow(u) {
  const admin = data.me.role === "admin";
  return `<div class="row intern" data-search="${esc([u.name, u.email, u.domain, u.status].join(" ").toLowerCase())}">
    <div><b>${esc(u.name)}</b> <span class="tag">${u.status}</span><br><small>${esc(u.email)}, ${esc(u.domain)}, mentor: ${esc(u.mentor || "not allocated")}</small><br>${progress(u.id)}</div>
    ${admin ? form("intern", `<input type="hidden" name="id" value="${u.id}">` + select("Status", "status", pairs(data.statuses), u.status) +
      select("Mentor", "mentor_id", [["", "None"], ...data.mentors.map(m => [m.id, `${m.name} (${m.domain})`])], u.mentor_id), "Save") : ""}</div>`;
}
function draw() {
  const { me, interns, tasks } = data, selected = interns.filter(u => u.status === "Selected");
  const stat = (label, n) => `<div class="box">${label}<b>${n}</b></div>`;
  let html = "";
  if (me.role === "intern") {
    const u = interns[0];
    html = `<div class="stats">${stat("Application status", u.status)}${stat("Domain", esc(u.domain))}${stat("Mentor", esc(u.mentor || "Not allocated"))}</div>${box("My progress", progress(u.id))}`;
  } else {
    html = `<div class="stats">${stat("Interns", interns.length)}${stat("Selected", selected.length)}${stat("Awaiting review", tasks.filter(t => t.status === "Submitted").length)}${stat("Tasks approved", tasks.filter(t => t.status === "Approved").length)}</div>`;
    html += box("Interns", `<input id="search" type="search" placeholder="Search name, domain or status" aria-label="Search interns">${interns.map(internRow).join("") || "<p>No interns yet.</p>"}`);
    if (selected.length) html += box("Assign a task or project", form("task", select("Intern", "intern_id", selected.map(u => [u.id, u.name])) + input("Title", "title") + input("Due date", "due", "date"), "Assign"));
    if (me.role === "admin") html += box("Add a mentor", form("mentor", input("Name", "name") + input("Email", "email", "email") + input("Password", "password", "password") + select("Domain", "domain", pairs(data.domains)), "Add mentor"));
  }
  html += box("Tasks and projects", tasks.map(taskRow).join("") || "<p>No tasks yet.</p>");
  if (me.role === "admin") html += box("Recent activity", data.activity.map(a => `<div class="row">${esc(a.action)} <small>${new Date(a.at).toLocaleString()}</small></div>`).join(""));
  app.innerHTML = `<header><b>Megthiran Portal</b><span>${esc(me.name)} (${me.role})</span><button id="out">Sign out</button></header><main>${html}</main><p id="msg" role="status"></p>`;
  document.getElementById("out").onclick = async () => { await api("logout", {}); authPage(); };
  const search = document.getElementById("search");
  if (search) search.oninput = () => app.querySelectorAll(".intern").forEach(r => r.style.display = r.dataset.search.includes(search.value.toLowerCase()) ? "" : "none");
}
async function load() { data = await api("state"); draw(); }
app.addEventListener("submit", async e => {
  e.preventDefault();
  const action = e.target.dataset.action;
  try {
    await api(action, Object.fromEntries(new FormData(e.target)));
    await load();
    document.getElementById("msg").textContent = "Saved.";
  } catch (err) { document.getElementById("msg").textContent = err.message; }
});
(async () => { domains = await api("domains"); await load().catch(() => authPage()); })();
