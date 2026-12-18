FROM node:22-alpine
WORKDIR /app
COPY dist/server/index.mjs dist/server/manage.mjs ./server/
COPY dist/web/dist/ ./web/dist/
RUN mkdir -p /data && chown node:node /data
ENV OB_HOST=0.0.0.0 OB_DB=/data/openbilanz.sqlite PORT=3300
USER node
EXPOSE 3300
CMD ["node","server/index.mjs","--set","storage.data-directory=\"/data\""]
