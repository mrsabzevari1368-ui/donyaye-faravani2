FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY . .
RUN mkdir -p uploads && chown -R node:node /app
USER node
ENV NODE_ENV=production
EXPOSE 8080
CMD ["npm", "start"]
