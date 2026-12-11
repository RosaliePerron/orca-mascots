FROM node:22-alpine
WORKDIR /app
COPY server/ ./
RUN mkdir /data && chown node /data
USER node
ENV PORT=8787 STATE_FILE=/data/instances.json
EXPOSE 8787
VOLUME /data
CMD ["node", "server.mjs"]
