const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const envFile = path.join(__dirname, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const { HOST = "127.0.0.1", PORT = 3000, ADMIN_EMAIL = "admin@megthiran.local", ADMIN_PASSWORD = "", DB_FILE = path.join(__dirname, "portal.db") } = process.env;
if (ADMIN_PASSWORD.length < 8) { console.error("Set ADMIN_PASSWORD (8+ characters) in .env or host settings."); process.exit(1); }
const DOMAINS = ["Full Stack Web Development", "Data Analytics", "UI/UX Design", "Python Development", "Java Development"];
const STATUSES = ["Applied", "Shortlisted", "Selected", "Rejected"];
const db = new DatabaseSync(DB_FILE);
db.exec(`
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
  role TEXT NOT NULL, domain TEXT, status TEXT, mentor_id INTEGER REFERENCES users(id));
CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, intern_id INTEGER NOT NULL REFERENCES users(id), title TEXT NOT NULL, due TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Assigned', link TEXT, note TEXT, feedback TEXT);
CREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, action TEXT NOT NULL, at TEXT NOT NULL)`);
const get = (sql, ...a) => db.prepare(sql).get(...a), all = (sql, ...a) => db.prepare(sql).all(...a), run = (sql, ...a) => db.prepare(sql).run(...a);
const track = action => run("INSERT INTO activity (action, at) VALUES (?, ?)", action, new Date().toISOString());
const hash = (pw, salt = crypto.randomBytes(16).toString("hex")) => salt + ":" + crypto.scryptSync(pw, salt, 64).toString("hex");
const verify = (pw, stored) => crypto.timingSafeEqual(Buffer.from(hash(pw, stored.split(":")[0])), Buffer.from(stored));
const createUser = (name, email, password, role, domain = null, status = null) =>
  run("INSERT INTO users (name, email, password, role, domain, status) VALUES (?, ?, ?, ?, ?, ?)", name, email, hash(password), role, domain, status);
if (!get("SELECT 1 FROM users WHERE role='admin'")) createUser("Admin", ADMIN_EMAIL.toLowerCase(), ADMIN_PASSWORD, "admin");

const sessions = new Map(), failures = new Map();
class Fail extends Error { constructor(code, message) { super(message); this.code = code; } }
const need = (ok, message, code = 400) => { if (!ok) throw new Fail(code, message); };
const text = (v, max = 100) => String(v || "").trim().slice(0, max);
const account = b => {
  const name = text(b.name), email = text(b.email).toLowerCase(), password = String(b.password || "");
  need(name.length >= 2 && /^\S+@\S+\.\S+$/.test(email) && password.length >= 8, "Enter a name, valid email and 8+ character password.");
  need(!get("SELECT 1 FROM users WHERE email=?", email), "That email already has an account.", 409);
  return [name, email, password];
};
const COLS = "u.id, u.name, u.email, u.role, u.domain, u.status, u.mentor_id";
function state(me) {
  const scope = me.role === "admin" ? ["1=1"] : me.role === "mentor" ? ["u.mentor_id=?", me.id] : ["u.id=?", me.id];
  const [where, ...a] = scope;
  return {
    me, domains: DOMAINS, statuses: STATUSES,
    interns: all(`SELECT ${COLS}, m.name AS mentor FROM users u LEFT JOIN users m ON m.id=u.mentor_id WHERE u.role='intern' AND ${where} ORDER BY u.id DESC`, ...a),
    tasks: all(`SELECT t.*, u.name AS intern FROM tasks t JOIN users u ON u.id=t.intern_id WHERE ${where} ORDER BY t.due`, ...a),
    mentors: me.role === "admin" ? all("SELECT id, name, domain FROM users WHERE role='mentor'") : [],
    activity: me.role === "admin" ? all("SELECT * FROM activity ORDER BY id DESC LIMIT 10") : []
  };
}
const routes = {
  mentor(b, me) {
    need(me.role === "admin", "Admins only.", 403); need(DOMAINS.includes(b.domain), "Choose a domain.");
    const [n, e, p] = account(b); createUser(n, e, p, "mentor", b.domain); track(`Mentor ${n} added`);
  },
  intern(b, me) {
    need(me.role === "admin", "Admins only.", 403);
    const u = get("SELECT * FROM users WHERE id=? AND role='intern'", Number(b.id));
    const mentor = b.mentor_id ? get("SELECT id FROM users WHERE id=? AND role='mentor'", Number(b.mentor_id)) : null;
    need(u && STATUSES.includes(b.status) && (!b.mentor_id || mentor), "Invalid update.");
    run("UPDATE users SET status=?, mentor_id=? WHERE id=?", b.status, mentor?.id ?? null, u.id);
    track(`${u.name}: ${b.status}, mentor ${mentor ? "assigned" : "not assigned"}`);
  },
  task(b, me) {
    const u = get("SELECT * FROM users WHERE id=? AND role='intern'", Number(b.intern_id));
    need(u && (me.role === "admin" || (me.role === "mentor" && u.mentor_id === me.id)), "Not your intern.", 403);
    need(u.status === "Selected", "Only selected interns can get tasks.");
    need(text(b.title) && /^\d{4}-\d{2}-\d{2}$/.test(b.due), "Enter a title and due date.");
    run("INSERT INTO tasks (intern_id, title, due) VALUES (?, ?, ?)", u.id, text(b.title), b.due); track(`Task "${text(b.title)}" given to ${u.name}`);
  },
  submit(b, me) {
    const t = get("SELECT * FROM tasks WHERE id=?", Number(b.id));
    need(t && t.intern_id === me.id, "Not your task.", 403);
    need(["Assigned", "Changes requested"].includes(t.status), "This task is not open for submission.");
    need(/^https?:\/\/\S+$/.test(b.link), "Enter a full link starting with http.");
    run("UPDATE tasks SET status='Submitted', link=?, note=? WHERE id=?", text(b.link, 500), text(b.note, 500), t.id); track(`${me.name} submitted "${t.title}"`);
  },
  review(b, me) {
    const t = get("SELECT t.*, u.mentor_id FROM tasks t JOIN users u ON u.id=t.intern_id WHERE t.id=?", Number(b.id));
    need(t && (me.role === "admin" || (me.role === "mentor" && t.mentor_id === me.id)), "Not allowed.", 403);
    need(t.status === "Submitted" && ["Approved", "Changes requested"].includes(b.status), "Nothing to review.");
    run("UPDATE tasks SET status=?, feedback=? WHERE id=?", b.status, text(b.feedback, 500), t.id); track(`"${t.title}": ${b.status}`);
  }
};
const files = { "/": ["index.html", "text/html"], "/app.js": ["app.js", "text/javascript"], "/styles.css": ["styles.css", "text/css"] };
async function handle(req, res) {
  const url = req.url.split("?")[0];
  const send = (code, body, headers = {}) => { res.writeHead(code, { "Content-Type": "application/json", ...headers }); res.end(JSON.stringify(body)); };
  res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("X-Frame-Options", "DENY"); res.setHeader("Content-Security-Policy", "default-src 'self'");
  if (req.method === "GET" && files[url]) {
    res.writeHead(200, { "Content-Type": files[url][1] + "; charset=utf-8" });
    return res.end(fs.readFileSync(path.join(__dirname, "public", files[url][0])));
  }
  if (url === "/health") return send(200, { ok: true });
  if (url === "/api/domains") return send(200, DOMAINS);
  let b = {};
  if (req.method === "POST") {
    need((req.headers["content-type"] || "").startsWith("application/json"), "Send JSON", 415);
    let raw = "";
    for await (const chunk of req) { raw += chunk; need(raw.length < 10000, "Too large", 413); }
    try { b = JSON.parse(raw) || {}; } catch { throw new Fail(400, "Bad JSON"); }
  }
  const sid = /(?:^|; )sid=([a-f0-9]+)/.exec(req.headers.cookie || "")?.[1];
  const session = sessions.get(sid);
  const me = session && session.until > Date.now() ? get(`SELECT ${COLS} FROM users u WHERE id=?`, session.id) : null;
  const cookie = (value, age) => ({ "Set-Cookie": `sid=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${process.env.RENDER ? "; Secure" : ""}` });
  const login = id => {
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, { id, until: Date.now() + 8 * 3600e3 });
    send(200, {}, cookie(token, 8 * 3600));
  };
  if (req.method === "POST" && url === "/api/register") {
    need(DOMAINS.includes(b.domain), "Choose a domain.");
    const [n, e, p] = account(b), r = createUser(n, e, p, "intern", b.domain, "Applied");
    track(`${n} registered for ${b.domain}`); return login(Number(r.lastInsertRowid));
  }
  if (req.method === "POST" && url === "/api/login") {
    const email = text(b.email).toLowerCase(), f = failures.get(email);
    need(!f || f.count < 5 || Date.now() > f.until, "Too many attempts. Try again in 15 minutes.", 429);
    const u = get("SELECT * FROM users WHERE email=?", email);
    if (!u || !verify(String(b.password || ""), u.password)) {
      failures.set(email, { count: f && Date.now() < f.until ? f.count + 1 : 1, until: Date.now() + 15 * 60e3 });
      throw new Fail(401, "Email or password is wrong.");
    }
    failures.delete(email); return login(u.id);
  }
  need(me, "Please sign in.", 401);
  if (url === "/api/state") return send(200, state(me));
  if (req.method === "POST" && url === "/api/logout") { sessions.delete(sid); return send(200, {}, cookie("", 0)); }
  const name = url.replace("/api/", "");
  need(req.method === "POST" && Object.hasOwn(routes, name), "Not found", 404);
  routes[name](b, me); send(200, {});
}
http.createServer((req, res) => handle(req, res).catch(e => {
  res.writeHead(e instanceof Fail ? e.code : 500, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: e instanceof Fail ? e.message : "Server error" }));
})).listen(PORT, HOST, () => console.log("Open http://localhost:" + PORT));
