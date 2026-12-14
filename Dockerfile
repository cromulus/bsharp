FROM node:22-alpine AS build
WORKDIR /app
RUN apk add --no-cache make
COPY package*.json ./
RUN npm ci
COPY src ./src
COPY static ./static
COPY scripts/build-pwa.mjs ./scripts/build-pwa.mjs
COPY Makefile tsconfig.json ./
RUN make build

FROM nginx:1.31.9-alpine@sha256:90b6bd2aec278b16b98221d64deb1d6d35d164567f507ab0716e6053878315aa
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
