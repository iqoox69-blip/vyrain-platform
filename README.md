# VYRAIN client platform

Clients create an account, send automation requests and follow each one's status.
VYRAIN manages every request from the admin dashboard at /admin.

## Pages
- /signup, /login: client account
- /dashboard: the client's requests with status
- /request: new automation request
- /admin: all requests, status, private notes (password = ADMIN_PASSWORD)

## Environment
- DATABASE_URL: Postgres connection string
- ADMIN_PASSWORD: admin login password (set it yourself in the Render dashboard)
- SESSION_SECRET: long random string for signing login cookies
- SITE_URL: marketing site address (default https://vyrain.onrender.com)

## Run
npm install && npm start
