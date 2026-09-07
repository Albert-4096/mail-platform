#!/bin/sh
set -e

CERT_DIR="${CERT_DIR:-./certs}"
mkdir -p "$CERT_DIR"

if [ ! -f "$CERT_DIR/cert.pem" ] || [ ! -f "$CERT_DIR/key.pem" ]; then
  echo "Generating self-signed certificate..."
  openssl req -x509 -newkey rsa:4096 -nodes -days 3650 \
    -keyout "$CERT_DIR/key.pem" -out "$CERT_DIR/cert.pem" \
    -subj "/CN=mail-platform.internal"
else
  echo "Existing certificate found, skipping generation."
fi

echo "Running database migrations..."
npm run db:migrate

echo "Seeding system labels and default domain/address..."
npm run db:seed

echo "Starting server..."
exec npm run start
