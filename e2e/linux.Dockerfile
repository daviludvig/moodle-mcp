# A Linux desktop in a box: real Chromium on a virtual display (Xvfb), xdg-utils,
# no desktop environment by default (generic xdg-open; XDG_CURRENT_DESKTOP=GNOME switches
# xdg-open to GNOME's gio, the Ubuntu/Fedora path),
# running as a normal user. Used by `npm run e2e:linux` and by CI.
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium xvfb xauth xdg-utils desktop-file-utils libglib2.0-bin ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# Containers can't use Chromium's sandbox; the rest keeps a fresh profile quiet.
RUN printf '%s\n' 'export CHROMIUM_FLAGS="$CHROMIUM_FLAGS --no-sandbox --no-first-run --no-default-browser-check --disable-gpu --disable-dev-shm-usage --password-store=basic --user-data-dir=/tmp/chromium-e2e --remote-debugging-port=9222"' \
      > /etc/chromium.d/e2e-flags
# Same effect as ticking "Always allow" on Chromium's "Open xdg-open?" prompt for moodlemcp:// links.
RUN mkdir -p /etc/chromium/policies/managed \
 && printf '%s\n' '{"AutoLaunchProtocolsFromOrigins":[{"protocol":"moodlemcp","allowed_origins":["*"]}]}' \
      > /etc/chromium/policies/managed/e2e.json

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
COPY e2e ./e2e
# /app stays root's, as after `sudo npm install -g`: logging in must not write there.
RUN npm run build

USER node
# Chromium is this user's default browser, like on a fresh desktop install.
RUN xdg-mime default chromium.desktop x-scheme-handler/http x-scheme-handler/https

CMD ["xvfb-run", "-a", "node", "e2e/login-flow.mjs"]
