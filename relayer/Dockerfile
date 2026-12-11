FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY src ./src
RUN npm run build
ENV HOST=0.0.0.0 PORT=4002 TX_DATABASE_PATH=/app/data/transactions.sqlite
RUN mkdir /app/data && chown node:node /app/data
USER node
EXPOSE 4002
CMD ["node", "dist/index.js"]
