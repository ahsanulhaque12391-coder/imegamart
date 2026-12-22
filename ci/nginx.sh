#!/bin/bash
# The origin lock in a real nginx, with the shop's own server block. Addresses of Cloudflare and of a stranger are put on this machine.
R=$PWD/results/nginx; mkdir -p "$R"
sudo apt-get install -y nginx > /dev/null 2>&1; nginx -v 2>&1 | tee "$R/result.txt"
sudo mkdir -p /etc/ssl/immbd && sudo openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=immbd.com -keyout /etc/ssl/immbd/origin.key -out /etc/ssl/immbd/origin.pem 2> /dev/null
sudo rm -f /etc/nginx/sites-enabled/*
cat > /tmp/up.conf <<'N'
server { listen 127.0.0.1:3102; location / { add_header X-Saw "$http_x_real_ip" always; return 200 "shop for $http_x_real_ip\n"; } }
N
cat > /tmp/others.conf <<'N'
server { listen 443 ssl; server_name feed.immbd.com; ssl_certificate /etc/ssl/immbd/origin.pem; ssl_certificate_key /etc/ssl/immbd/origin.key; location / { return 200 "feed\n"; } }
server { listen 443 ssl; server_name other-site.test; ssl_certificate /etc/ssl/immbd/origin.pem; ssl_certificate_key /etc/ssl/immbd/origin.key; location / { return 200 "other\n"; } }
N
sudo cp /tmp/up.conf /tmp/others.conf deploy/hostinger/nginx-immbd.conf /etc/nginx/conf.d/
for a in 192.0.2.1 203.0.113.9; do sudo ip addr add $a/32 dev lo; done
FAIL=0
ask() { # from, host, claimed visitor, port -> status and body
  curl -sk -m 5 --interface "$1" --resolve "$2:443:${4:-192.0.2.1}" -H "CF-Connecting-IP: $3" -w ' %{http_code}' "https://$2/" | tr -d '\n'; }
want() { local got; got=$(ask "$2" "$3" "$4" "$5"); if [[ "$got" == $6 ]]; then echo "ok    $1: $got"; else echo "FAIL  $1: got '$got', want '$6'"; FAIL=1; fi | tee -a "$R/result.txt"; }
say() { echo "== $1" | tee -a "$R/result.txt"; }
load() { sudo nginx -t 2>&1 | grep -v 'syntax is ok' | tee -a "$R/result.txt"; sudo systemctl restart nginx; sleep 1; }
CF=173.245.48.7; sudo ip addr add $CF/32 dev lo

say 'today, no lock'
load
want 'a customer through Cloudflare' $CF immbd.com 198.51.100.77 '' 'shop for 198.51.100.77 200'
want 'a stranger straight at the server' 203.0.113.9 immbd.com 198.51.100.77 '' 'shop for 203.0.113.9 200'

say 'the recipe that was in the repository (allow/deny inside location /)'
cp ci/old-origin-lock.conf /tmp/old.conf
sudo mkdir -p /etc/nginx/snippets && sudo cp /tmp/old.conf /etc/nginx/snippets/cloudflare-origin-lock.conf
sudo sed -i 's#^    location / {#    location / {\n        include snippets/cloudflare-origin-lock.conf;#' /etc/nginx/conf.d/nginx-immbd.conf
load
echo "old recipe, a customer through Cloudflare: $(ask $CF immbd.com 198.51.100.77 | grep -oE '[0-9]{3}$')" | tee -a "$R/result.txt"

say 'the new lock, switched on as its own instructions say'
sudo cp deploy/hostinger/nginx-immbd.conf /etc/nginx/conf.d/nginx-immbd.conf
sudo cp deploy/hostinger/nginx-origin-lock.conf /etc/nginx/conf.d/immbd-origin-lock.conf
load
want 'step 1 alone changes nothing' 203.0.113.9 immbd.com 198.51.100.77 '' 'shop for 203.0.113.9 200'
LINE=$(grep -oE 'if \(\$immbd_from_cloudflare = 0\) \{ return 403; \}' deploy/hostinger/nginx-origin-lock.conf)
sudo awk -v l="    $LINE" '{print} /listen 443/{s=1} s&&/server_name immbd.com/{print l; s=0}' deploy/hostinger/nginx-immbd.conf | sudo tee /etc/nginx/conf.d/nginx-immbd.conf > /dev/null
load
want 'a customer through Cloudflare' $CF immbd.com 198.51.100.77 '' 'shop for 198.51.100.77 200'
want 'the same with www' $CF www.immbd.com 198.51.100.77 '' 'shop for 198.51.100.77 200'
want 'a stranger straight at the server' 203.0.113.9 immbd.com 198.51.100.77 '' '*403'
want 'a stranger who claims to be Cloudflare' 203.0.113.9 immbd.com $CF '' '*403'
want 'the server itself' 127.0.0.1 immbd.com 198.51.100.77 127.0.0.1 'shop for * 200'
want 'feed.immbd.com for a stranger' 203.0.113.9 feed.immbd.com 198.51.100.77 '' 'feed 200'
want 'another site for a stranger' 203.0.113.9 other-site.test 198.51.100.77 '' 'other 200'
n=0; bad=0
for r in $(grep -oE '^    [0-9.]+/[0-9]+' deploy/hostinger/nginx-origin-lock.conf); do
  first=$(python3 -c "import ipaddress as i; n=i.ip_network('$r'); print(n[1], n[-2])")
  for a in $first; do sudo ip addr add $a/32 dev lo 2> /dev/null; n=$((n+1)); [[ "$(ask $a immbd.com 198.51.100.77)" == *200 ]] || { bad=$((bad+1)); echo "FAIL $a of $r"; }; done
done
echo "first and last address of every Cloudflare range: $n asked, $bad refused" | tee -a "$R/result.txt"; [ $bad = 0 ] || FAIL=1

say 'the way back: that one line deleted'
sudo sed -i '/immbd_from_cloudflare = 0/d' /etc/nginx/conf.d/nginx-immbd.conf; load
want 'a customer through Cloudflare' $CF immbd.com 198.51.100.77 '' 'shop for 198.51.100.77 200'
want 'a stranger straight at the server' 203.0.113.9 immbd.com 198.51.100.77 '' 'shop for 203.0.113.9 200'
grep -c '^FAIL' "$R/result.txt" | sed 's/^/failures: /' | tee -a "$R/result.txt"
