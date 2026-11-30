# Global Field Kick Off — the finished wall, as one small nginx image.
#
# It holds the wall page and the baked entries (annual-connect/wall-data, made with "Bake the wall" on the
# review page). It has no backend and makes no calls outside itself: three.js, the font and the music are inside.
#
#   docker build -t gfko-wall .
#   docker run --rm -p 8080:80 gfko-wall        then open http://localhost:8080
#
# If the platform does not allow containers to run as root, use
#   FROM nginxinc/nginx-unprivileged:stable-alpine
# and change "listen 80" to "listen 8080" in deploy/nginx.conf and EXPOSE below.
FROM nginx:stable-alpine

COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY annual-connect/index.html /usr/share/nginx/html/index.html
COPY annual-connect/src/      /usr/share/nginx/html/src/
COPY annual-connect/vendor/   /usr/share/nginx/html/vendor/
COPY annual-connect/assets/   /usr/share/nginx/html/assets/
COPY annual-connect/wall-data/ /usr/share/nginx/html/wall-data/

# The entry and review pages need the collecting site; they are not part of this image.
# Without baked data the wall would show sample people, so the build stops unless that is asked for:
#   docker build --build-arg SAMPLE=1 -t gfko-wall-sample .
ARG SAMPLE=0
RUN rm -f /usr/share/nginx/html/src/join.js /usr/share/nginx/html/src/review.js /usr/share/nginx/html/wall-data/README.md \
 && if [ "$SAMPLE" != "1" ] && [ ! -f /usr/share/nginx/html/wall-data/data.json ]; then \
      echo "No baked wall found: unzip wall-data.zip into annual-connect/ first (annual-connect/wall-data/data.json)." >&2; exit 1; fi

EXPOSE 80
