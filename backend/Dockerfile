FROM node:24.21.0-trixie
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-17 && rm -rf /var/lib/apt/lists/*
ENV PATH="/usr/lib/postgresql/17/bin:${PATH}"
WORKDIR /app
RUN npm install --global --ignore-scripts npm@11.19.0 && chown node:node /app
USER node
COPY --chown=node:node package*.json tsconfig.json eslint.config.js ./
COPY --chown=node:node frontend/package.json frontend/
COPY --chown=node:node backend/package.json backend/
RUN npm ci --ignore-scripts --workspace backend
COPY --chown=node:node shared shared
COPY --chown=node:node backend backend
CMD ["npm", "run", "verify", "--workspace", "backend"]
