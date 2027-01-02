#!/usr/bin/env bash
# Установка сервера онлайна Osh Drift на чистый Ubuntu 22.04/24.04 или Debian 12.
# Запуск от root:  curl -fsSL https://oshdrift.com.kg/online/install.sh | bash
# Можно запускать повторно. Сервер сам берёт новую версию server.mjs с сайта раз в 10 минут.
set -euo pipefail
HOST=online.oshdrift.com.kg
SRC=https://oshdrift.com.kg/online/server.mjs
DIR=/opt/osh-online
WS=8.23.4

main() {
  [ "$(id -u)" = 0 ] || { echo "Запустите от root: сначала введите  sudo -i"; exit 1; }
  command -v apt-get >/dev/null || { echo "Нужен Ubuntu или Debian"; exit 1; }
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  # Новый сервер сам ставит обновления в первые минуты: ждём, а не падаем
  echo 'DPkg::Lock::Timeout "600";' > /etc/apt/apt.conf.d/90osh-online
  for p in apache2 nginx; do
    if systemctl is-active --quiet $p 2>/dev/null; then echo "На сервере уже работает $p и занимает адрес. Если сайтов на нём нет, введите:  systemctl disable --now $p   и запустите установку ещё раз."; exit 1; fi
  done
  # Мало памяти: добавляем файл подкачки
  if [ "$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)" -lt 1500 ] && [ -z "$(swapon --noheadings 2>/dev/null)" ] && [ ! -e /swapfile ]; then
    if fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab; else rm -f /swapfile; fi
  fi
  echo "1/5 Обновляю список программ"; apt-get update -qq
  echo "2/5 Ставлю программы"; apt-get install -y -qq curl ca-certificates gnupg >/dev/null
  if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 18 ]; then
    if [ "$(apt-cache policy nodejs | sed -n 's/.*Candidate: \([0-9]*\).*/\1/p')" -ge 18 ] 2>/dev/null; then apt-get install -y -qq nodejs npm >/dev/null
    else curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null; apt-get install -y -qq nodejs >/dev/null; fi
  fi
  if ! command -v caddy >/dev/null; then
    if apt-cache show caddy >/dev/null 2>&1; then apt-get install -y -qq caddy >/dev/null
    else
      curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
      curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
      apt-get update -qq; apt-get install -y -qq caddy >/dev/null
    fi
  fi

  echo "3/5 Ставлю сервер игры"
  id osh-online >/dev/null 2>&1 || useradd --system --home-dir "$DIR" --shell /usr/sbin/nologin osh-online
  mkdir -p "$DIR"; cd "$DIR"
  echo '{"private":true,"type":"module"}' > package.json
  npm install --silent --no-audit --no-fund --ignore-scripts "ws@$WS"
  curl -fsSL "$SRC" -o new.mjs; node --check new.mjs; mv new.mjs server.mjs
  cat > update.sh <<'U'
#!/bin/sh
# Новая версия с сайта: проверить и подменить, сервер перезапустится сам
cd /opt/osh-online || exit 1
curl -fsSL --max-time 60 https://oshdrift.com.kg/online/server.mjs -o new.mjs || exit 0
if ! cmp -s new.mjs server.mjs && grep -q 'Osh Drift online' new.mjs && node --check new.mjs; then mv new.mjs server.mjs; else rm -f new.mjs; fi
U
  chmod 755 update.sh; chown -R osh-online:osh-online "$DIR"

  cat > /etc/systemd/system/osh-online.service <<U
[Unit]
Description=Osh Drift online
After=network-online.target
Wants=network-online.target
[Service]
User=osh-online
WorkingDirectory=$DIR
Environment=PORT=8787 HOST=127.0.0.1 WATCH=1
ExecStart=$(command -v node) $DIR/server.mjs
Restart=always
RestartSec=2
LimitNOFILE=20000
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
[Install]
WantedBy=multi-user.target
U
  cat > /etc/systemd/system/osh-online-update.service <<U
[Unit]
Description=Osh Drift online update
[Service]
Type=oneshot
User=osh-online
ExecStart=$DIR/update.sh
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DIR
ProtectHome=true
PrivateTmp=true
U
  cat > /etc/systemd/system/osh-online-update.timer <<U
[Unit]
Description=Osh Drift online update every 10 minutes
[Timer]
OnBootSec=2min
OnUnitActiveSec=10min
[Install]
WantedBy=timers.target
U

  echo "4/5 Настраиваю защищённый адрес $HOST"
  mkdir -p /etc/caddy
  [ -f /etc/caddy/Caddyfile ] && [ ! -f /etc/caddy/Caddyfile.old ] && cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.old
  # Адреса игроков в журнал не пишем: так обещано в условиях
  printf '{\n\tlog default {\n\t\texclude http.log.error http.log.access\n\t}\n}\n%s {\n\treverse_proxy 127.0.0.1:8787\n}\n' "$HOST" > /etc/caddy/Caddyfile
  if command -v ufw >/dev/null && ufw status | grep -q '^Status: active'; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi
  systemctl daemon-reload
  systemctl enable --quiet osh-online osh-online-update.timer caddy
  systemctl restart osh-online osh-online-update.timer caddy

  echo "5/5 Проверяю"
  for i in 1 2 3 4 5 6 7 8 9 10; do curl -fs http://127.0.0.1:8787/health >/dev/null && break; sleep 1; done
  if ! curl -fs http://127.0.0.1:8787/health; then echo; echo "Сервер не запустился. Пришлите этот текст:"; journalctl -u osh-online -n 20 --no-pager; exit 1; fi
  IP=$(curl -fs4 --max-time 10 https://api.ipify.org || hostname -I | awk '{print $1}')
  echo; echo; echo "ГОТОВО. Сервер игры работает."
  echo "Адрес этого сервера (IP): $IP"
  DNS=$(getent ahostsv4 "$HOST" | awk '{print $1; exit}' || true)
  if [ -z "$DNS" ]; then echo "Осталось: в Cloudflare добавить запись  A  online  $IP  (серое облако). Онлайн включится сам через несколько минут после этого."; exit 0; fi
  if [ "$DNS" != "$IP" ]; then echo "Запись online ведёт на $DNS, а нужен $IP. Исправьте её в Cloudflare и выключите оранжевое облако."; exit 0; fi
  echo "Адрес настроен верно, получаю защищённое соединение (до двух минут)…"
  systemctl restart caddy
  for i in $(seq 1 24); do curl -fs --max-time 8 "https://$HOST/health" >/dev/null && { echo "https://$HOST открывается. ОНЛАЙН РАБОТАЕТ!"; exit 0; }; sleep 5; done
  echo "Адрес пока не открывается снаружи. Проверьте в кабинете icloud.kg, что порты 80 и 443 открыты, и пришлите этот текст:"; journalctl -u caddy -n 12 --no-pager
}
main
