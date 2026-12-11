# Free deployment

This repository includes a Render Blueprint for the React platform, Python API, and AgriSmart marketplace. The configuration uses Render free services and a free PostgreSQL database.

## Create the deployment

1. Push this repository to GitHub and open Render, then choose **New > Blueprint** and connect the repository.
2. During Blueprint setup, enter a Google App Password for `SMTP_PASSWORD`, create a strong password for `AGRISMART_ADMIN_PASSWORD`, and set the same long random `AGRISMART_PROVISION_KEY` on both the API and marketplace services. Render generates `JWT_SECRET` and the platform subscription admin key.
3. Create the services and wait for the static site, API, marketplace, and database to deploy. The configured public URLs use the `zeraatuk-*.onrender.com` names. If Render assigns different names, update the API CORS/frontend URL values and frontend API/market URLs in `render.yaml`, then redeploy.
4. Visit `https://zeraatuk-web.onrender.com/?admin=subscriptions` for platform subscription approvals. Support requests are stored in PostgreSQL and emailed to `ADMIN_EMAIL` when SMTP is configured; review them at `https://zeraatuk-web.onrender.com/?admin=support`. The marketplace provisioning key must match on both backend services for automatic registration.

## Free-tier data limits

This is a free demo deployment. Render free web services can sleep when idle and their local filesystem is temporary. The marketplace currently stores its data in SQLite and product uploads on the service filesystem, so those can reset after a restart, redeploy, or sleep cycle. Render's free PostgreSQL database expires after 30 days. Do not use this configuration for important customer or production data; durable operation needs persistent paid storage or a separate database and file-storage provider.

The deployment starts with fresh production data; it does not upload local marketplace databases, `.env` files, or customer uploads.
