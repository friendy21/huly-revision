FROM hardcoreeng/base-slim:v20261219
WORKDIR /usr/src/app

COPY bundle/bundle.js ./

# GeoLite2 databases are populated at runtime by a sidecar/init-container
# running ghcr.io/maxmind/geoipupdate (see dev/docker-compose.yaml). The
# directory is created empty; geoip.ts gracefully no-ops if the files are
# absent ("IP geolocation disabled").
RUN mkdir -p /usr/src/geodb

EXPOSE 4007
CMD [ "node", "bundle.js" ]
