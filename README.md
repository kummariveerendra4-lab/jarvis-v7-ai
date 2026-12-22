# JARVIS V7 AI

A mobile-friendly, password-protected web assistant built with Node.js and the built-in HTTP server. It includes a local-response mode and optional Gemini-powered chat.

## Features

- Private login page and session-based access control
- Mobile chat interface
- Optional Gemini API integration
- Local replies for a small set of greetings and basic ECE/AI questions
- Browser voice input and speech output where supported
- Health endpoint at `/health`
- Automated syntax, regression, and HTTP runtime tests

## Requirements

- Node.js 22 or newer
- A modern browser
- A Gemini API key only if you want AI-generated replies beyond the built-in local responses

## Run locally

1. Install Node.js 22 or newer.
2. Clone this repository.
3. In the project directory, set the required environment variables.
4. Start the server with `npm start`.
5. Open `http://localhost:10000/login`.

Example environment variables (use your own private values; never commit them):

```bash
PORT=10000
JARVIS_LOGIN_PASSWORD=replace-with-a-long-private-password
JARVIS_SESSION_SECRET=replace-with-at-least-64-random-characters
GEMINI_API_KEY=your-gemini-api-key
GEMINI_MODEL=gemini-3.8-flash
```

On Windows PowerShell, set them for the current terminal before running `npm start`:

```powershell
$env:PORT="10000"
$env:JARVIS_LOGIN_PASSWORD="replace-with-a-long-private-password"
$env:JARVIS_SESSION_SECRET="replace-with-at-least-64-random-characters"
$env:GEMINI_API_KEY="your-gemini-api-key"
$env:GEMINI_MODEL="gemini-3.8-flash"
npm start
```

The login password and session-secret variables are required. The session secret must contain at least 64 characters. The Gemini key is optional: local built-in replies work without it; other chat requests return a configuration error until a key is supplied.

## Tests

Run:

```bash
npm test
```

The test suite uses Node's built-in test runner and does not require third-party packages or a Gemini key. GitHub Actions runs the suite on pushes to `main` and `fix/**`, and on pull requests targeting `main`.

## Deployment notes

This is a Node.js web service, not a static-site-only project.

- Build command: none
- Start command: `npm start`
- Runtime: Node.js 22+
- Health-check path: `/health`
- Configure `JARVIS_LOGIN_PASSWORD` and `JARVIS_SESSION_SECRET` as private environment variables in the hosting provider.
- Configure `GEMINI_API_KEY` only if Gemini replies are required.
- Use an HTTPS deployment. The session cookie is marked `Secure`, so browsers will not send it over ordinary HTTP.
- Do not place API keys or passwords in source files, screenshots, or commits.

## Current limitations

- Sessions are stored in server memory and are cleared when the process restarts. A persistent session store is not implemented.
- Chat history is held by the browser and sent with chat requests; it is not stored as a durable server-side conversation.
- Voice features depend on browser and device support.
- The local response set is intentionally limited. General AI responses require a configured Gemini API key.

## Security reminders

- Use unique, strong credentials and keep hosting environment variables private.
- Deploy behind HTTPS.
- Review hosting logs and access settings before sharing the URL.
- Do not expose the private assistant URL or login password publicly.
