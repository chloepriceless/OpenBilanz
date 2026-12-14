FROM node:22-alpine
COPY dist/intake/index.mjs /app/index.mjs
ENV OB_INTAKE_DIR=/config OB_INTAKE_STATE=/state
RUN mkdir /state && chown node:node /state
USER node
ENTRYPOINT ["node","/app/index.mjs"]
