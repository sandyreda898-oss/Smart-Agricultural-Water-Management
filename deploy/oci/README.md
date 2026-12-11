# OCI Always Free deployment

This option runs the React platform, FastAPI service, AgriSmart marketplace, and PostgreSQL together on one OCI Ampere VM. It uses an Always Free VM and persistent Docker volumes. Keep the account on Always Free resources only; do not upgrade or create paid resources.

## Account and VM

1. Create an Oracle Cloud Free Tier account. Oracle requires a payment card for identity verification; it says the card is not charged unless the account is upgraded. Complete any card entry yourself. Do not send card details or cloud credentials in chat.
2. Create one VM using an Always Free eligible Ubuntu ARM image, Ampere A1, 2 OCPUs and 12 GB RAM, with a 47 GB boot volume. Assign an ephemeral public IPv4 address. Do not add a paid load balancer or paid storage.
3. In the VM subnet security list, allow inbound TCP 22 (your IP only if possible), TCP 80, and TCP 443. These ports are needed for SSH and HTTPS certificates. Leave all other inbound ports closed.
4. SSH into the VM. Install Docker Engine and the Compose plugin using Docker's official Ubuntu instructions. Then clone this public repository:

   ```sh
   sudo git clone https://github.com/sandyreda898-oss/Smart-Agricultural-Water-Management.git /opt/zeraatuk
   cd /opt/zeraatuk
   ```

5. Create the private runtime configuration and start services:

   ```sh
   sudo bash deploy/oci/setup-env.sh
   sudo docker compose --env-file .env -f deploy/oci/compose.yaml up -d --build
   ```

   The script asks for the VM's public IPv4 address, creates random database/admin secrets, and prints the two admin credentials once. Save them privately. It never adds secrets to Git.
6. Wait for Caddy to obtain HTTPS certificates, then open the platform URL printed by the script. The marketplace is on its separate URL. Set `SMTP_PASSWORD` in `.env` to a Google App Password if subscription/support email delivery is required, then restart with `sudo docker compose --env-file .env -f deploy/oci/compose.yaml up -d`.

The site uses `sslip.io` names derived from the VM IP so it can obtain HTTPS without buying a domain. If a region has no free A1 capacity, do not switch to a paid shape; try later or choose another Always Free region/account setup.
