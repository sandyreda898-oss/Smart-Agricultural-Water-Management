#!/usr/bin/env bash
set -euo pipefail

if [[ -e .env ]]; then
  echo "A .env file already exists here; leaving it unchanged."
  exit 1
fi
read -r -p "OCI instance public IPv4: " public_ip
if [[ ! "$public_ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  echo "Enter the VM's public IPv4 address." >&2
  exit 1
fi
platform_domain="${public_ip}.sslip.io"
market_domain="market.${public_ip}.sslip.io"
db_password="$(openssl rand -hex 24)"
jwt_secret="$(openssl rand -hex 32)"
admin_api_key="$(openssl rand -hex 32)"
provision_key="$(openssl rand -hex 32)"
market_admin_password="$(openssl rand -hex 16)"
cat > .env <<EOF
PLATFORM_DOMAIN=${platform_domain}
MARKET_DOMAIN=${market_domain}
PLATFORM_URL=https://${platform_domain}
MARKET_URL=https://${market_domain}
DB_NAME=zeraatuk
DB_USER=zeraatuk
DB_PASSWORD=${db_password}
JWT_SECRET=${jwt_secret}
ADMIN_API_KEY=${admin_api_key}
ADMIN_EMAIL=sandyreda898@gmail.com
AGRISMART_PROVISION_KEY=${provision_key}
AGRISMART_ADMIN_PASSWORD=${market_admin_password}
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=sandyreda898@gmail.com
SMTP_FROM=sandyreda898@gmail.com
SMTP_PASSWORD=
EOF
chmod 600 .env
printf '
Saved private environment file: %s/.env
' "$PWD"
printf 'Platform URL: https://%s
Marketplace URL: https://%s
' "$platform_domain" "$market_domain"
printf 'Platform admin API key: %s
Market admin password: %s
Save these privately; do not paste them in chat or commit .env.
' "$admin_api_key" "$market_admin_password"
