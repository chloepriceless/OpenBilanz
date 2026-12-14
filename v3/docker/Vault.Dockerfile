FROM node:22-alpine
WORKDIR /app
COPY dist/hosting/index.mjs /app/hosting/index.mjs
COPY dist/web/dist /app/web/dist
ENV OB_VAULT_LISTEN=0.0.0.0 OB_VAULT_DIR=/data OB_VAULT_KEY_FILE=/keys/storage.key OB_SUPPORT_PUBLIC=/keys/support.public PORT=3338
USER node
EXPOSE 3338
ENTRYPOINT ["node","hosting/index.mjs"]
