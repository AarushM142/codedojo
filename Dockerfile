# Builds the API, the browser app and the runner. The image holds no secrets: settings come from the host's environment at run time.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build && npm run build:server

FROM node:24-slim
# prlimit (util-linux) sets the kernel memory limit for each student run. The executor starts it from /usr/bin/prlimit.
RUN apt-get update \
 && apt-get install -y --no-install-recommends util-linux \
 && rm -rf /var/lib/apt/lists/* \
 && test -x /usr/bin/prlimit
COPY --from=denoland/deno:bin-2.9.10 /deno /usr/local/bin/deno
ENV DENO_PATH=/usr/local/bin/deno
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
# A false secret for AC-3.5. Owned by root and unreadable by the node user, which the API and every student run use.
# The build fails unless the file exists, is non-empty, is root 0600 and holds the marker. deploy/check.mjs relies on this.
RUN printf 'PLANTED-%s\n' "$(head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n')" > /app/planted-secret.txt \
 && chown root:root /app/planted-secret.txt \
 && chmod 600 /app/planted-secret.txt \
 && test -s /app/planted-secret.txt \
 && test "$(stat -c "%U %a" /app/planted-secret.txt)" = "root 600" \
 && grep -qE "^PLANTED-[0-9a-f]{32}$" /app/planted-secret.txt
ENV NODE_ENV=production
ENV PORT=8787
EXPOSE 8787
USER node
CMD ["node", "dist-server/main.js"]
