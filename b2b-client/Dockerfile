# minimal image for the machine-to-machine worker
FROM node:20-alpine
WORKDIR /app

COPY package*.json ./
COPY . .

# run as a non-root user, consistent with the other services
RUN addgroup -S app && adduser -S app -G app && chown -R app:app /app
USER app

CMD ["npm", "start"]
