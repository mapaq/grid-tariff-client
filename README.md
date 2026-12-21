# grid-tariff-client

A simple client that reads tariff data from the Swedish **Grid Tariff API** ([Eltariff-API](https://github.com/RI-SE/Eltariff-API))
and shows the tariffs and their hourly prices. It is currently set up for **Göteborg Energi Nät** and can switch between
their **UAT** and **Prod** environments.

**Live site:** https://mapaq.github.io/grid-tariff-client/ (the UI is in Swedish)

## What it shows

- All tariffs (consumption and feed-in) with fixed fee, energy price and power price, with or without VAT.
- Time-of-use tariffs ("Tidsindelad"): the high/low price for every hour of the chosen date, derived from the
  tariff rules, the weekday/weekend patterns and the holiday list in the API response.
- Hourly-priced tariffs ("timpris"): the hourly prices from the `/prices` endpoint, as a chart you can step through day by day,
  with actual and preview prices in different colors and negative (feed-in) prices below a zero line.
- A date picker, a UAT/Prod switch and a free-text filter. "Raw data" panels show exactly what the API returned,
  and which request it came from.

## How it works

The page is a static site (`index.html`, plus a manifest, icons and a small service worker for installing it as an app). The browser calls the Göteborg Energi API directly
(`https://api.goteborgenergi.cloud/gridtariff/v0/…` for Prod and `https://api.uat.goteborgenergi.cloud/gridtariff/v0/…` for UAT),
so the data is always fresh. There is no backend, no proxy and no pipeline that generates files.

Hourly prices are fetched when the tariffs load, for every price list: the previous month, the current month and everything
ahead (so all preview prices are included). Older dates are fetched one calendar month at a time, when a card needs them.

This relies on the API allowing cross-origin requests from browsers (CORS). If a request is blocked, or the network is down,
the page says so instead of showing data.

## Run locally

Any static file server works, for example (needs Python 3, no packages):

```
python3 -m http.server 8000   # Windows: py -m http.server 8000  →  http://localhost:8000
```

Add `?env=uat` to the URL to start in the UAT environment. Add `?date=2026-12-24` to open a specific date (works on the live site too).

## Install as an app (phone)

The page is an installable web app (PWA): it opens full screen from its own icon, without the browser's address bar.

- **Android (Chrome, Ecosia and other Chromium browsers):** open the site, then use the **Installera appen** button in the
  page header if it appears, or the browser menu → **Install app** / **Add to home screen**.
- **iPhone/iPad:** open the site, tap the share button → **Add to Home Screen**.

The app shell (the page itself) is cached so it opens without network, but prices and tariffs are always fetched live from the API,
so they need a connection. Icons live in `icons/` (`icon.svg` and `icon-maskable.svg` are the editable sources; the PNG files are
rendered from them).

## Tests

```
node tests/page.test.js   # page logic with mocked API responses, no dependencies
node tests/pwa.test.js    # manifest, icons, service worker
```

It runs on every pull request and before every publish.

## Publishing (one-time setup)

1. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Merge to `main`, or run the workflow manually from the **Actions** tab. The workflow only copies `index.html`
   to GitHub Pages; it does not run on a schedule.

## Data and disclaimer

This is a private open source project and is not affiliated with Göteborg Energi or any other grid company.
The data is fetched from the grid company's public API, which follows the [Eltariff-API](https://github.com/RI-SE/Eltariff-API)
standard. Always verify prices and tariffs directly with the source. The MIT license covers this code only, not the data.

## License

[MIT](LICENSE)
