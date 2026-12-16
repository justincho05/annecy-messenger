#!/bin/zsh
cd "${0:A:h}"
command -v node >/dev/null || { echo "Node.js 24.10 이상을 설치해 주세요."; exit 1; }
[[ -d node_modules/openai ]] || npm ci --ignore-scripts || exit 1
ip=$(ipconfig getifaddr en0 || ipconfig getifaddr en1)
echo "내 브라우저 http://localhost:8766"
[[ -z "$ip" ]] || echo "동료 브라우저 http://$ip:8766"
exec node server.mjs
