#!/bin/zsh
cd "${0:A:h}"
runtime="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3"
[[ -x "$runtime" ]] || runtime=python3
ip=$(ipconfig getifaddr en0 || ipconfig getifaddr en1)
echo "내 브라우저 http://localhost:8766"
[[ -z "$ip" ]] || echo "동료 브라우저 http://$ip:8766"
exec "$runtime" server.py
