## Before packaging

The desktop app ships with placeholder addresses (`auraplex.example`). Replace them with your own:

* `desktop/.env`: `FRONT_URL`, the Auraplex web app the desktop app opens.
* `desktop-package/package.json`: `author` email and `homepage` (the Linux .deb package needs an author email),
  and the three `publish.url` entries if you host updates.

## Automatic updates

Automatic updates are off unless the server tells the app where to look. To turn them on:

1. Upload the build output (`deploy/`, including `latest.yml`, `latest-mac.yml` and `latest-linux.yml`) to a web address you control.
2. Set `DESKTOP_UPDATES_URL` to that address in the front service's environment (see `dev/docker-compose.yaml`).
   `DESKTOP_UPDATES_CHANNEL` is optional and defaults to `latest`.

The app never falls back to the upstream project's download server.
