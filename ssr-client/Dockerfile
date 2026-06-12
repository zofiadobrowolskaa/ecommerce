# single-stage node image for the server-side-rendered client
FROM node:20-alpine
WORKDIR /app

# install dependencies first for better layer caching
COPY package*.json ./
RUN npm install --omit=dev

# copy the app (server, views, static assets)
COPY . .

# drop root to satisfy the same non-root policy as the other services
RUN addgroup -S app && adduser -S app -G app && chown -R app:app /app
USER app

EXPOSE 4000
CMD ["npm", "start"]
