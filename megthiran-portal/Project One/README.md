# Megthiran Internship Management Portal
Full-stack portal: intern registration, domain selection, application status, mentor allocation, task/project submissions and progress.

Tech: HTML, CSS, JavaScript, Node.js, REST API, SQLite. No npm packages.

## Run (Node.js 22.13+)
1. Copy `.env.example` to `.env` and set ADMIN_PASSWORD (8+ characters).
2. `npm start`, then open http://localhost:3000
3. Sign in with admin@megthiran.local (or your ADMIN_EMAIL) and your password.

## Demo flow
1. Intern registers and picks a domain.
2. Admin adds a mentor, marks the intern Selected and allocates the mentor.
3. Mentor (or admin) assigns a task.
4. Intern submits a GitHub or Drive link.
5. Mentor approves or asks for changes; progress updates.

## API
GET /api/domains, /api/state, /health. POST /api/register, login, logout, mentor, intern, task, submit, review

## Deploy
Push to GitHub, then Render > New > Blueprint.
Render's free plan loses the SQLite file on restart, redeploy or spin-down. Use persistent storage for real data.

## Limits
Submissions are links, not file uploads. No password reset. Sessions end when the server restarts.
