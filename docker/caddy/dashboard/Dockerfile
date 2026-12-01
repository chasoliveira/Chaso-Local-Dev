FROM caddy:2.10-alpine

RUN apk add --no-cache nodejs

WORKDIR /app
COPY server.js index.html styles.css app.js ./

ENV PORT=8080
EXPOSE 8080

ENTRYPOINT ["node", "server.js"]
