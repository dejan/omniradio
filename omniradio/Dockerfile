# The page loads nowplaying.ts as a module; serve.ts transpiles it on the way out,
# here it's transpiled once at build time and keeps its name (nginx serves .ts as JS).
FROM oven/bun:1 AS build
WORKDIR /app
COPY . .
RUN mkdir dist \
 && cp -r index.html stations.json sw.js favicon.svg og.png manifest.webmanifest icons vendor dist/ \
 && bun build nowplaying.ts --no-bundle --outfile=dist/nowplaying.ts

FROM public.ecr.aws/nginx/nginx:1.29-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
