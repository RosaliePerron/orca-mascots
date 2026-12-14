# The page bundled down for old browsers (a Samsung TV's Chrome 63): see server/legacy/entry.js.
FROM node:22-alpine AS legacy
WORKDIR /src
COPY server/ ./
RUN npx --yes esbuild@0.24.2 legacy/entry.js --bundle --format=iife --target=chrome63 --outfile=/legacy.js

FROM node:22-alpine
WORKDIR /app
COPY server/ ./
COPY --from=legacy /legacy.js ./public/legacy.js
RUN mkdir /data && chown node /data
USER node
ENV PORT=8787 STATE_FILE=/data/instances.json
EXPOSE 8787
VOLUME /data
CMD ["node", "server.mjs"]
