#!/bin/bash
# The server's own PHP + Apache image (deploy/hostinger/Dockerfile), kept between runs.
set -euo pipefail
if [ -f /tmp/image/immbd-app.tar.gz ]; then gunzip -c /tmp/image/immbd-app.tar.gz | docker load; exit; fi
docker build -q -t immbd-app deploy/hostinger
mkdir -p /tmp/image && docker save immbd-app | gzip -1 > /tmp/image/immbd-app.tar.gz
