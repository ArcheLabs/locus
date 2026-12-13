#!/usr/bin/env bash
set -euo pipefail
pid=$(docker inspect -f '{{.State.Pid}}' locus-jam-dev)
((pid > 1))
exec nsenter -t "$pid" -n /usr/bin/python3 -I -B /var/lib/locus-jam/server/validators.py
