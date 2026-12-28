# Settings of the front service

These environment variables belong to the Auraplex additions of `pods/front`. All of them are optional.

## FRONT_PROXY_COUNT

How many proxies **of your own** stand between the internet and the front. Default: `1`.

The TV and visitor pages have no sign-in, so tries are limited per caller. The address of the caller is
read from `X-Forwarded-For`. Every proxy adds the address it was called from at the end of that header,
and everything before that can be made up by the caller.

| Setup | Value |
| --- | --- |
| Browser → front | `0` |
| Browser → one proxy (Traefik, nginx, ingress) → front | `1` |
| Browser → CDN (Cloudflare) → one proxy → front | `2` |

- Too low: every visitor has the address of the CDN, so one person can use up the limit for everybody.
- Too high: a caller can write any address into the header and get around the limit.

The proxies must add to `X-Forwarded-For`, not pass it on unchanged, and the front must not be reachable
around them. IPv6 callers are counted per /64 network.

To check it, open the TV page from two networks (for example the office and a phone without Wi-Fi) and
ask for a new code more than 30 times from one of them. Only that one may get an error.

## PICTURE_CACHE_REDIS_URL

A Redis for small pictures. Without it, pictures come from the storage.

## TV_PAIRING_REDIS_URL

A Redis for the six-digit codes of TVs that wait to be connected. Default: `PICTURE_CACHE_REDIS_URL`.
Set it when the picture cache drops entries once it is full. Without any Redis the codes are kept in memory,
which is enough for a single front. With several fronts a Redis is needed.

Only the workspace id is stored, never the key of the TV link. If Redis does not answer within two seconds,
connecting a new TV fails; screens that are already connected keep working.
