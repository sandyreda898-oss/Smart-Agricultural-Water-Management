# Production deployment

This project is prepared as a Render Blueprint because it contains three deployable parts: the React platform, the Python API, and the AgriSmart marketplace server. `render.yaml` provisions those services, a managed PostgreSQL database, and persistent disks for uploaded plant images and marketplace records.

## Create the deployment

1. Push this folder to a **private GitHub repository**. Keep `.env`, `backend/uploads`, `AgriSmart/data`, SQLite files, and `node_modules` out of Git; the root `.gitignore` excludes them. The marketplace starts with a fresh production database and admin account.
2. In Render, choose **New → Blueprint**, connect that private repository, and use its `render.yaml`.
3. During Blueprint setup, enter a Google App Password for `SMTP_PASSWORD`, create a strong password (at least 12 characters) for `AGRISMART_ADMIN_PASSWORD`, and set the same long random `AGRISMART_PROVISION_KEY` on both the API and marketplace services. Render generates `JWT_SECRET` and the platform subscription admin key.
4. Review the Render price summary before creating the services. The current configuration is estimated at about **US$39/month** before tax or usage changes: Python API (2 GB) $25, marketplace server (512 MB) $7, PostgreSQL (256 MB) $6, plus about $1 for 4 GB total disk. The React static site is free. Render's free Postgres expires after 30 days, so this Blueprint uses paid persistent storage.
5. After deployment, use the Render-assigned admin variables for the AgriSmart admin login and visit `https://zeraatuk-web.onrender.com/?admin=subscriptions` for platform subscription approvals. If Render assigns a different public hostname, update `CORS_ORIGINS`, `FRONTEND_URL`, `PUBLIC_API_URL`, and the frontend API/market URLs in `render.yaml`, then redeploy.
6. Support requests are saved in the platform database and emailed to `ADMIN_EMAIL` when SMTP is configured. Review them at `https://zeraatuk-web.onrender.com/?admin=support` with the platform admin key. The marketplace account provisioning key must match on both backend services for automatic registration.

The deployment creates an empty production database; it does not upload the local marketplace SQLite database or local customer image folders. This avoids publishing local account and customer data. Export and migrate those records separately only if they are intentionally needed in production.
