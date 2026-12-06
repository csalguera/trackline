# Trackline

Trackline is a responsive web application for organizing and monitoring job applications. It gives users a single workspace for recording opportunities, moving applications through hiring stages, keeping notes, reviewing application history, and maintaining daily search goals.

## **Live Demo:** [Trackline](https://trackline-eosin.vercel.app/)

The project is designed for students, recent graduates, career changers, and others managing multiple applications across a changing job search. It provides a practical alternative to spreadsheets or disconnected documents by presenting the job-search process in a focused Kanban-style interface.

## Screenshots

### Desktop Dashboard

<img
  src="docs/screenshots/dashboard-desktop.png"
  alt="Trackline desktop dashboard"
  width="600"
/>

### Mobile Dashboard

<img
  src="docs/screenshots/dashboard-mobile.png"
  alt="Trackline mobile dashboard"
  width="150"
/>

## Table of Contents

- [Features](#features)
- [Technology Stack](#technology-stack)
- [Production Deployment](#production-deployment)
- [Getting Started](#getting-started)
- [Development-only Cloud Functions and Local Emulators](#development-only-cloud-functions-and-local-emulators)
- [Project Structure](#project-structure)
- [Application Workflow](#application-workflow)
- [Data Management and Persistence](#data-management-and-persistence)
- [Responsive Design](#responsive-design)
- [Development Status](#development-status)
- [Roadmap](#roadmap)
- [Academic Context](#academic-context)

## Features

### MVP features

- **Firebase Google authentication** — Sign in with Google, persist the session, switch Google accounts, and sign out.
- **Firestore-backed workspace** — Applications, notes, stage timelines, archives, preferences, and events are scoped to the signed-in Firebase account.
- **Custom hiring board** — New boards start with Interested, Applied, Phone Screen, Interview, and Offer. Users can add, edit, and delete stages, and add, reorder, and delete columns. Interested and Applied remain foundational columns. Existing legacy boards may retain Assessment and Final Interview.
- **Stage history** — Moving forward or backward updates the current stage and appends to the timeline; backward movement does not discard later history. Timeline entries can also be explicitly removed.
- **Application management** — Create and edit application details, search and filter the board, and move applications by drag-and-drop or stage controls.
- **Persistent card layouts** — Choose detailed or compact cards; the selection is saved to Firestore.
- **Reactive daily goals** — Configure a target and see progress update from eligible applications submitted today.
- **Notes and archives** — Create, edit, and delete timestamped notes. Archive, restore, and permanently delete archived applications with their associated event data.
- **Persistent events and Upcoming** — Store interviews, assessments, follow-ups, and other events in Firestore. The Upcoming widget reacts to event updates and shows the next relevant events.
- **Manual Google Calendar actions** — Optionally export an event, update or remove its copy, open it in Google Calendar, and re-export it after removal. Changes are never synchronized automatically.
- **Persistent preferences** — Daily goal, time zone, and card view are saved per account.
- **Responsive, accessible interface** — Desktop, tablet, and mobile layouts with keyboard-operable controls and dialogs.

Quick Add is currently a demonstration flow; extracting application details from job-posting URLs remains future work. Dark mode is also not yet a complete persisted theme.

## Technology Stack

| Technology          | Purpose                                                                         |
| ------------------- | ------------------------------------------------------------------------------- |
| React 19            | Functional components and browser UI state                                      |
| React DOM 19        | Mounting the application in the browser                                         |
| TypeScript          | Static typing for components, state, and application data                       |
| Vite 8              | Development server and production bundling                                      |
| Tailwind CSS 4      | Tailwind theme and utility integration                                          |
| `@tailwindcss/vite` | Tailwind CSS 4 Vite integration                                                 |
| Firebase            | Authentication and Cloud Firestore using the modular JavaScript SDK            |
| Firebase Functions  | Development-only TypeScript callable and local Functions emulator              |
| Vercel              | Production frontend hosting with automatic GitHub deployments                  |
| `@firebase/rules-unit-testing` | Firestore security-rule tests against the Firebase Emulator Suite       |
| Custom CSS          | Primary visual implementation, layout, responsive states, and component styling |
| Oxlint              | JavaScript and React linting                                                    |

Firebase Authentication and Cloud Firestore provide the production backend. The Functions package contains a local connectivity-test callable; it does not read or write Firestore.

## Production Deployment

The production frontend is hosted at [trackline-eosin.vercel.app](https://trackline-eosin.vercel.app/). GitHub-connected Vercel deployments publish repository updates automatically. Firebase Authentication handles sign-in, and Cloud Firestore stores account data; Firebase Hosting is not the production frontend host. Cloud Functions remain development-only and are not deployed.

## Getting Started

### Prerequisites

- npm
- Node.js and npm capable of running Vite 8
- Node.js 22 for the Cloud Functions runtime
- Java 11 or later to run the Firebase Local Emulator Suite

The root web-app package does not pin a Node.js version; `functions/package.json` declares Node.js 22 for the Cloud Functions runtime.

### Clone and install

```bash
git clone <repository-url>
cd final-project
npm install
npm install --prefix functions
cp .env.example .env.local
```

Replace `<repository-url>` with the repository's GitHub or source-control URL.

### Configure Firebase Authentication

1. Create a Firebase project in the [Firebase Console](https://console.firebase.google.com/).
2. In **Project settings**, register a **Web app** and copy its Firebase web configuration. These values identify the Firebase project; do not use Admin SDK credentials or service-account private keys in the browser app.
3. In **Authentication → Sign-in method**, enable **Google** and choose the project support email.
4. In **Authentication → Settings → Authorized domains**, add `localhost` and `trackline-eosin.vercel.app`. Add any Vercel preview hostname individually if you need to test authentication on that preview.
5. Add the web app configuration values to `.env.local`, created from `.env.example`:

   ```dotenv
   VITE_FIREBASE_API_KEY=
   VITE_FIREBASE_AUTH_DOMAIN=
   VITE_FIREBASE_PROJECT_ID=
   VITE_FIREBASE_STORAGE_BUCKET=
   VITE_FIREBASE_MESSAGING_SENDER_ID=
   VITE_FIREBASE_APP_ID=
   VITE_GOOGLE_CALENDAR_CLIENT_ID=
   ```

   Fill in the values from the Firebase web app configuration. `.env.local` is ignored by Git; `.env.example` contains variable names only.
6. Restart the Vite development server after changing environment variables.

Firebase Authentication uses browser-local persistence, so users remain signed in across refreshes and browser restarts until they sign out. The app waits for Firebase to resolve the saved session before showing either the landing screen or authenticated workspace.

For production, configure the same `VITE_FIREBASE_*` values and, if enabling Calendar, `VITE_GOOGLE_CALENDAR_CLIENT_ID` in the Vercel project's environment variables, then redeploy.

### Enable Cloud Firestore

1. In the same Firebase project, open **Build → Firestore Database** and create a database.
2. Deploy the repository's `firestore.rules` before using application writes. The rules restrict each user to `users/{uid}/applications/{applicationId}` where `{uid}` matches the authenticated Firebase UID; permanent deletion is allowed only for that user's archived applications, and unrelated document paths are denied.
3. The included `firebase.json` maps the rules file and configures the local Firestore Emulator. It intentionally does not contain a project ID.

Deploy rules with the Firebase CLI after signing in and selecting your project:

```bash
npx firebase login
npx firebase deploy --only firestore:rules --project <your-firebase-project-id>
```

You can also copy `firestore.rules` into **Firestore Database → Rules** in the Firebase Console and publish them there. Rules are not deployed automatically.

### Test Firestore security rules

The rules test suite uses the Firestore Emulator and does not access a production Firebase project. Start the Firebase emulators:

```bash
npm run emulators
```

In another terminal, run:

```bash
FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 npm run test:rules
```

The tests cover authenticated ownership, unauthenticated access, cross-user access, immutable creation timestamps, valid stages, note count validation, archive-state transitions, legacy applications, and deletion restrictions.

### Configure Google Calendar

Google Calendar is optional and uses Google Identity Services' browser token flow. It does not require a redirect URI or a server-side token exchange. To enable it:

1. In the Google Cloud project associated with the app, enable the **Google Calendar API**.
2. Configure the Google Auth Platform consent screen and add these scopes:
   - `openid` and `email` are used only to verify that the authorized Google account matches the Google account linked to the signed-in Firebase user.
   - `https://www.googleapis.com/auth/calendar.app.created` permits Trackline to create a dedicated calendar and manage events on calendars created by this application. Trackline does not request access to the user's other calendars.
3. Create an OAuth client ID for a **Web application** and add these origins under **Authorized JavaScript origins**: `http://localhost:5173` for local Vite development and `https://trackline-eosin.vercel.app` for production. Add any preview origin individually if needed. If the consent screen is in testing mode, add the test accounts. This browser token flow does not use a redirect URI.
4. Put the client ID (not a client secret) in `.env.local`:

   ```dotenv
   VITE_GOOGLE_CALENDAR_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
   ```

5. Restart Vite and connect Google Calendar from **Settings**. The first authorization creates a dedicated calendar named **Trackline**. If an API request times out during calendar creation, Trackline records an uncertain setup state and will not silently create another calendar; check Google Calendar before explicitly retrying.

If the deployment uses a restrictive Content Security Policy, allow Google Identity Services at `https://accounts.google.com/gsi/client`, its authorization frames at `https://accounts.google.com/gsi/`, and `https://www.googleapis.com` for API requests. A popup-based authorization flow should use the `Cross-Origin-Opener-Policy: same-origin-allow-popups` policy when COOP headers are configured.

Access tokens are kept only in memory and are discarded on expiry, disconnect, sign-out, or account change. Calendar event export is opt-in per new event or an explicit action on an existing event. Event edits are not sent automatically; use **Update Google Calendar** when desired. Removing an exported copy is also a separate action. Deleting a local event leaves its Google Calendar copy untouched and the app warns about this before deletion. Disconnecting does not delete already exported calendar events.

### Development-only Cloud Functions and Local Emulators

Cloud Functions are not deployed and are not part of the production request path. The `functions/` package is for local development and uses TypeScript, Firebase Functions v2 callable handlers, and the Node.js 22 runtime. The local Functions endpoint is configured for `us-central1`. The callable `verifyBackendConnection` requires Firebase Authentication and returns only `{ connected: true, authenticated: true }`; it accepts no meaningful client data and does not access Firestore.

The project includes the Firebase CLI as a development dependency, so no global CLI installation is required. Install both packages after cloning:

```bash
npm install
npm install --prefix functions
```

Opt in to the local emulator mode in the ignored `.env.local` file:

```dotenv
VITE_USE_FIREBASE_EMULATORS=true
VITE_FIREBASE_EMULATOR_PROJECT_ID=demo-trackline
```

The remaining emulator host and port variables are listed in `.env.example` and default to loopback addresses (`127.0.0.1`) with the Auth, Firestore, and Functions ports `9099`, `8080`, and `5001`. Emulator mode uses the `demo-trackline` project ID and dummy web configuration, so it does not require the production Firebase web configuration. Only project IDs beginning with `demo-` and localhost emulator hosts are accepted. Emulator connections are enabled only in Vite development builds; production builds reject the opt-in flag.

Use two terminals for manual frontend testing:

```bash
npm run emulators
```

This builds the Functions package, then starts the Auth, Firestore, and Functions emulators plus the Emulator Suite UI, all bound to `127.0.0.1`. In the second terminal:

```bash
npm run dev
```

Sign in through the local Google provider flow. The Auth emulator serves a simulated provider sign-in page and does not contact Google. After signing in, a small development-only **Local backend test** control appears; click **Test backend connection** to invoke the callable. It is not shown in production builds or when emulator mode is off. The Emulator Suite UI is available at `http://127.0.0.1:4000`.

Automated checks are available through:

```bash
npm run functions:lint
npm run functions:test
npm run test:backend:emulator
```

`functions:test` covers authenticated and unauthenticated handler behavior. `test:backend:emulator` builds the function, starts isolated demo-project emulators for the test duration, verifies unauthenticated rejection, signs in a temporary emulator user, verifies the callable response, and verifies rejection again after sign-out. No live Firebase project is contacted.

For future backend configuration, use typed parameters from `firebase-functions/params`; use `defineSecret` for credentials and bind each secret only to the functions that need it. Keep non-secret local overrides in ignored `functions/.env.local` or project-specific `.env.<project-id>` files. Local secret overrides belong in the ignored `functions/.secret.local` file. Never commit secrets, service-account keys, `.runtimeconfig.json`, or populated environment files. No secret is needed by the current callable.

Starting emulators and building locally do not deploy Firebase resources or change billing. Deploying Cloud Functions to a Firebase project requires the Blaze (pay-as-you-go) plan; do not deploy or upgrade billing as part of local development. The active `.firebaserc` project alias remains unchanged, and emulator commands explicitly use `demo-trackline`.

The Functions runtime options are intentionally modest: Node.js 22, 256 MiB memory, a 10-second timeout, at most two instances, and no minimum warm instances. These choices do not create resources until a deployment is explicitly performed.

### Start the development server

```bash
npm run dev
```

Vite will print the local development URL in the terminal.

### Run lint checks

```bash
npm run lint
```

This runs the project's Oxlint configuration.

### Create a production build

```bash
npm run build
```

The build runs `tsc -b` and then creates the optimized Vite bundle in `dist/`.

### Preview the production build

```bash
npm run preview
```

Run this after a successful production build to serve the generated output locally.

No formatting script is currently defined. See `package.json` for the available build, lint, test, emulator, and preview scripts.

## Project Structure

```text
final-project/
├── functions/
│   ├── src/
│   │   ├── index.ts
│   │   └── verifyBackendConnection.ts
│   ├── test/
│   └── package.json
├── public/
│   ├── favicon.svg
│   └── icons.svg
├── src/
│   ├── contexts/
│   │   ├── AuthContext.tsx
│   │   └── GoogleCalendarContext.tsx
│   ├── components/
│   │   ├── ApplicationEvents.tsx
│   │   ├── BoardManagementDialogs.tsx
│   │   ├── GoogleCalendarSettings.tsx
│   │   └── Icon.tsx
│   ├── data/
│   │   ├── stages.mjs
│   │   └── timezones.ts
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── useApplications.ts
│   │   ├── useBoardConfiguration.ts
│   │   ├── useUpcomingApplicationEvents.ts
│   │   └── useUserSettings.ts
│   ├── lib/
│   │   └── firebase.ts
│   ├── services/
│   │   ├── applicationEventService.ts
│   │   ├── applicationService.ts
│   │   ├── boardConfigurationService.ts
│   │   ├── googleCalendarApi.ts
│   │   └── userSettingsService.ts
│   ├── types/
│   │   ├── application.ts
│   │   ├── applicationEvent.ts
│   │   ├── board.ts
│   │   └── userSettings.ts
│   ├── utils/
│   │   ├── applicationGoal.mjs
│   │   └── boardConfiguration.mjs
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── index.html
├── firebase.json
├── firestore.rules
├── package.json
├── package-lock.json
├── README.md
└── vite.config.ts
```

### Main directories

- `src/App.tsx` — Dashboard, application workflows, Upcoming widget, archive, and settings composition.
- `src/contexts/` and `src/hooks/` — Firebase authentication, Calendar authorization, and reactive Firestore subscriptions.
- `src/components/` — Event management, board configuration dialogs, Calendar settings, and shared UI.
- `src/services/` — Firestore application, board, event, and preference operations plus Google Calendar API calls.
- `src/utils/` and `src/types/` — Board rules, daily-goal calculations, shared data types, and formatting helpers.
- `src/lib/firebase.ts` — Initializes Firebase Authentication, Firestore, and the development-only Functions client.
- `functions/src/` — Local Firebase Functions v2 connectivity handler.
- `firestore.rules` — Owner-scoped Firestore authorization and document validation.
- `firebase.json` — Local Firebase Emulator Suite and rules configuration.
- `public/` — Static assets served by the Vite/Vercel frontend.

Most application-specific UI remains consolidated in `src/App.tsx`. Supporting types, data, hooks, formatting, and icon definitions have been separated into the directories above.

## Application Workflow

1. **Sign in** — Use Google authentication; switch accounts from the profile menu when needed.
2. **Configure the board** — New boards start with Interested, Applied, Phone Screen, Interview, and Offer. Add or manage stages and columns from the board controls.
3. **Add and find applications** — Create applications manually, then search or filter by company, role, location, or stage. Quick Add URL extraction is a future enhancement.
4. **Update progress** — Move applications by drag-and-drop or stage controls. Backward moves preserve existing timeline entries and append the new transition.
5. **Review details** — Manage notes, stage history, and persistent events from the application details drawer.
6. **Plan upcoming events** — The Upcoming widget updates from event changes. Export, update, remove, open, or re-export a Google Calendar copy explicitly.
7. **Manage inactive opportunities** — Archive and restore applications across sessions, or permanently delete archived records.
8. **Set preferences** — Configure daily goals, time zone, and persistent detailed or compact card views.

## Data Management and Persistence

Firebase Authentication provides account identity, while Firestore is the source of truth for each signed-in user's workspace.

- Applications live at `users/{uid}/applications/{applicationId}`. Stable document IDs, stage IDs, timestamps, archive state, and stage history persist across refreshes and devices. Stage moves append history, including backward moves; they do not automatically erase earlier entries.
- Custom columns and stages are stored at `users/{uid}/settings/board`. Adding, editing, deleting, and reordering board items persist to Firestore. Deleting a stage reassigns affected applications to a remaining stage in the same column while preserving notes, events, metadata, and archive status.
- Notes are stored with their application; events are stored in `users/{uid}/applications/{applicationId}/events/{eventId}`. Firestore subscriptions keep applications, event lists, and the Upcoming widget reactive.
- Archive metadata remains on the application document. Restore returns the same application to its stage; permanent deletion is limited to archived applications and removes their event subcollection.
- Preferences at `users/{uid}/settings/preferences` include the daily goal, time zone, and card view. Goal progress is derived from submitted applications dated today in the selected time zone and refreshes as application or preference data changes.
- Google Calendar settings are stored at `users/{uid}/settings/googleCalendar`; event documents retain validated Calendar linkage metadata. OAuth access tokens remain in memory and are never written to Firestore. Export, update, removal, and re-export are explicit user actions.
- Firestore rules enforce account ownership and validate application, board, preference, event, and Calendar metadata. Deploy the repository's rules to the Firebase project before using Firestore features.

Clearing browser site data does not delete Firestore application records, events, or preferences.

## Responsive Design

The interface uses desktop, tablet, and mobile CSS breakpoints:

- At widths below 1,200 px, the desktop sidebar is replaced with a fixed mobile header.
- At widths below 768 px, dashboard widgets and settings navigation become mobile-oriented layouts.
- At widths below 600 px, page padding and headers are further condensed, dialogs become bottom sheets, and the Kanban interface is limited to a selected stage.
- The mobile board navigation provides stage selection and previous/next controls rather than exposing every desktop column at once.
- The archive table changes into stacked application cards on narrow screens.
- Custom CSS provides focus states, responsive dialogs, drawers, menus, cards, and table layouts.

## Development Status

Trackline's MVP is deployed at [trackline-eosin.vercel.app](https://trackline-eosin.vercel.app/), with automatic Vercel deployments connected to GitHub. Firebase Authentication and Firestore provide the production backend. The deployed MVP includes account switching, persistent applications and notes, customizable boards, non-destructive stage history, archives, preferences, events, reactive goals and Upcoming events, and optional manual Google Calendar actions.

The Firebase project must have Google Authentication enabled, Firestore configured, and the repository's security rules deployed. Google Calendar is optional and also requires its API, OAuth client, and Vercel environment variable to be configured.

## Roadmap

- [x] Deploy the production frontend on Vercel with GitHub-connected deployments.
- [x] Add Firebase Google authentication, account switching, and account-scoped Firestore data.
- [x] Persist applications, notes, stage histories, archives, board configuration, preferences, and events.
- [x] Support customizable hiring stages and columns, detailed/compact cards, and reactive daily goals.
- [x] Add the reactive Upcoming widget and optional manual Calendar export, update, removal, and re-export.
- [ ] Extract application details from job-posting URLs in Quick Add.
- [ ] Add browser-extension or listing-capture support for faster application entry.
- [ ] Consider optional automatic Calendar synchronization.
- [ ] Complete the dark-mode theme and continue accessibility improvements.
- [ ] Expand automated coverage for end-to-end account and persistence flows.

## Academic Context

Trackline originated as a React and TypeScript university final project focused on helping users organize a job search more consistently. The implementation emphasizes a clear user workflow, responsive interface design, Firebase-backed application data, and a structure that can support future integrations.
