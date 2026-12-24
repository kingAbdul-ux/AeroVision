# AeroVision Production Deployment

## Recommended hosting

- **Frontend and Node.js backend:** Render, Railway, Fly.io, Azure App Service, or a VM with Node.js 20+.
- **Database/auth:** Existing Neon project for dashboard account data and Neon Auth/Data API.
- **Static-only alternative:** Host `dist/` on Netlify or Azure Static Web Apps and run `server.cjs` on a Node.js host.

When frontend and backend are hosted separately, set `VITE_API_BASE_URL` at frontend build time to the backend public HTTPS origin (for example, `https://api.example.com`). API calls use relative `/api` URLs when this variable is empty, so same-origin hosting is preferred.

## Build and run

```powershell
npm ci
npm run build
$env:NODE_ENV="production"
$env:PORT="4000"
npm start
```

The production backend serves `dist/` and `/api/*` routes on the configured port. Verify:

```powershell
curl http://localhost:4000/api/health
curl http://localhost:4000/api/opensky/states
```

## Environment variables

Server-only secrets (never add a `VITE_` prefix):

| Variable | Required | Purpose |
|---|---:|---|
| `GEMINI_API_KEY` | Recommended | Aviation AI provider |
| `GEMINI_MODEL` | Optional | Gemini model override |
| `OPENSKY_CLIENT_ID` | Optional | OpenSky authenticated API |
| `OPENSKY_CLIENT_SECRET` | Optional | OpenSky authenticated API |
| `AVIATIONSTACK_API_KEY` | Recommended | AviationStack flights |
| `OPENWEATHER_API_KEY` | Recommended | OpenWeather and weather tiles |
| `RAPIDAPI_KEY` | Optional | AeroDataBox airport search |

Runtime variables:

| Variable | Purpose |
|---|---|
| `PORT` | Backend listening port |
| `NODE_ENV` | Set to `production` |
| `CORS_ALLOWED_ORIGINS` | Comma-separated exact frontend origins, for separate hosting |
| `VITE_API_BASE_URL` | Frontend build-time backend origin |
| `VITE_NEON_AUTH_URL` | Public Neon Auth endpoint |
| `VITE_NEON_DATA_API_URL` | Public Neon Data API endpoint |

Copy `.env.example` to `.env` for local use only. Never commit `.env`, `.env.local`, credentials, private keys, or certificate files. Configure real secrets in the hosting provider's environment/settings, not in repository files.

Before production launch:

1. Use HTTPS for frontend and backend.
2. Set `CORS_ALLOWED_ORIGINS` to exact frontend origins.
3. Add the production frontend origin to Neon Auth and Data API trusted origins.
4. Use a CDN or object host for `dist/` if not serving it from the Node.js process.
5. Add uptime checks for `/api/health`.
6. Rotate the existing provider keys before public deployment.
7. Review provider quotas and 429 behavior.

# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

## Backend API

Start the Express API from this directory with `node server.cjs`. It listens on port `4000`, serves the existing OpenSky and health endpoints, and provides `POST /api/ai/chat`.

To enable AI chat, add `GEMINI_API_KEY` to the server's `.env` file. Obtain a key from [Google AI Studio](https://aistudio.google.com/apikey). `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`, a low-latency Gemini model. If you have a model override, ensure it is available to your API key. See `.env.example` for the variable names. Keep the provider key server-side; do not use a `VITE_` prefix.

The backend uses Google's official `@google/genai` Node.js SDK. Restart `node server.cjs` after changing the server `.env` configuration.

The chat endpoint accepts a `messages` array containing `{ "role": "user" | "assistant", "content": "..." }` entries and returns the generated text as `{ "reply": "...", "model": "..." }`.

## Cloud-synced dashboard

The operations dashboard supports Neon Managed Auth accounts and stores each account's watchlist, alerts, monitoring snapshots, and aircraft trails in Neon. The browser uses Neon Auth and the Data API; PostgreSQL row-level security restricts each account to its own record. No database password or server secret is exposed to Vite.

The project endpoints are listed as `VITE_NEON_AUTH_URL` and `VITE_NEON_DATA_API_URL` in `.env.example`. Copy those lines into the existing `.env` file without replacing its other settings. These are public endpoint URLs, not credentials.

The schema migration is [001_dashboard_state.sql](./database/migrations/001_dashboard_state.sql). It is already applied to the connected Neon project. Apply it once to any additional Neon branch before using cloud sync there. The dashboard imports this browser's saved data once, only when the first signed-in account has no cloud record; the browser copy is retained.

Before production deployment, add the app's production origin to Neon Auth and the Data API CORS allowlist, enable email verification, and configure a production email provider. The current Auth configuration is suitable for local testing.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
