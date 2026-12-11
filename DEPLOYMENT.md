# Deploy the full platform on OCI Always Free

The full deployment uses one OCI Ampere A1 VM for the React frontend, FastAPI API, AgriSmart marketplace, and PostgreSQL. Docker volumes keep database and uploaded-image data on the VM boot volume. See [`deploy/oci/README.md`](deploy/oci/README.md) for account setup, VM limits, firewall ports, HTTPS, SMTP, and launch commands.

OCI requires payment-card verification for signup. Oracle states that the card is not charged unless the account is upgraded. Use only resources marked Always Free; do not upgrade or create paid resources. Oracle may reclaim an Always Free VM that stays below its published usage thresholds for a week, so keep a separate backup of important data.

The production databases start empty. Local `.env`, SQLite databases, uploaded files, and customer data are excluded from the repository. `deploy/oci/setup-env.sh` creates private random secrets on the VM; it does not commit them.

The Render Blueprint has been removed because this deployment uses OCI instead.
