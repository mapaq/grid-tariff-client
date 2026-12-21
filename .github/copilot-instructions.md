# Instruktioner för Copilot

Statisk webbsida (PWA) som visar elnätstariffer från Eltariff-API:t. Se README.md.

## Struktur
- All sidlogik, HTML och CSS ligger i `index.html`. `sw.js` är en service worker.
- Ingen backend, inget byggsteg och inga beroenden. Lägg inte till några utan att fråga.

## Språk
- Texter i gränssnittet och kodkommentarer skrivs på svenska.

## Tester
Kör båda innan en pull request:

    node tests/page.test.js
    node tests/pwa.test.js

Ny sidlogik ska få test i `tests/page.test.js`.

## Publicering
Merge till `main` publicerar direkt till GitHub Pages. Arbeta alltid på en egen branch.
