# Trackline

Trackline is a responsive web application for organizing and monitoring job applications. It gives users a single workspace for recording opportunities, moving applications through hiring stages, keeping notes, reviewing application history, and maintaining daily search goals.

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
- [Getting Started](#getting-started)
- [Cloud Functions and Local Emulators](#cloud-functions-and-local-emulators)
- [Project Structure](#project-structure)
- [Application Workflow](#application-workflow)
- [Data Management and Persistence](#data-management-and-persistence)
- [Responsive Design](#responsive-design)
- [Development Status](#development-status)
- [Roadmap](#roadmap)
- [Academic Context](#academic-context)

## Features

### Implemented application features

- **Google authentication** — Firebase Authentication supports Google sign-in and account creation, persists sessions across browser restarts, and protects authenticated views.
- **Account-aware profile** — The sidebar, mobile navigation, and profile settings display the signed-in Google account's name, email, and photo when available.
- **Cloud application storage** — Applications are loaded and synchronized through a Firestore subcollection owned by the signed-in Firebase UID.
- **Application editing** — Company, position, location, employment type, application date, compensation, job URL, and description can be updated without replacing stage history or other metadata.
- **Persisted stage movement** — Hiring-stage changes, backward-move corrections, and stage history are stored together on the application document.
- **Per-account preferences** — Daily goal, time-zone, and card-view preferences are stored in the signed-in user's Firestore settings document.
- **Kanban application board** — Applications are grouped by hiring stage, including Interested, Applied, Phone Screen, Assessment, Interview, Final Interview, and Offer.
- **Application creation** — Users can add an application manually with company, role, location, employment type, stage, and related fields.
- **Application details** — Application cards open a detail drawer with overview, notes, timeline, and events views.
- **Desktop stage movement** — Applications can be moved between columns through drag-and-drop or the stage controls.
- **Mobile stage navigation** — Small screens present one hiring stage at a time with a stage selector and previous/next controls.
- **Backward move confirmation** — Moving an application backward in the hiring process prompts the user before later stage history is removed.
- **Stage history** — The Timeline view records and displays stage changes and application creation activity.
- **Timeline stage removal** — Individual timeline entries can be removed when more than one stage remains.
- **Persistent application notes** — Authenticated users can create, edit, and delete structured notes stored with their application in Firestore. Notes retain their original creation time and show the last-edited time when applicable.
- **Search** — The board searches companies, roles, and locations.
- **Hiring-stage filtering** — The board filter menu limits visible applications to a selected stage.
- **Persistent archiving and restoration** — Applications can be archived to Firestore and restored to their unchanged hiring stage across sessions and devices.
- **Archive management** — Archived applications are searchable, sortable by archive date, restorable individually or in bulk, and can be permanently deleted after confirmation.
- **Daily goals** — Users can enable a daily application target and view progress against a hard-coded demonstration progress count.
- **Persistent application events** — Interviews, assessments, follow-ups, and other events are stored in Firestore with date, time-zone, location, and notes.
- **Manual Google Calendar export** — Users can optionally export individual events to a dedicated Trackline calendar, update or remove an export, and open it in Google Calendar. Exports never synchronize automatically.
- **Time-zone preferences** — The application detects the browser time zone and allows the preference to be saved locally.
- **Settings page** — Settings include profile information, Google Calendar connection controls, daily goals, hiring-stage presentation, and appearance controls.
- **Responsive navigation** — The desktop sidebar becomes a fixed mobile header and drawer-style navigation on smaller screens.
- **Local feedback** — Toast notifications provide feedback for stage changes, notes, archiving, restoration, and settings actions.
- **Keyboard and accessibility behavior** — The interface uses semantic buttons and form controls, focus indicators, dialog labels, and Escape/outside-click dismissal for menus.

### Prototype-only or incomplete functionality

The following interactions are user-interface demonstrations rather than complete management features:

- Quick Add validates a URL and simulates a one-second import, then presents fixed demonstration application data.
- Daily Goal progress is not currently calculated from applications created during the current day.
- Application overview editing now saves the supported application fields, and a provided job posting URL can be opened. Job descriptions are shown in full rather than fetched from a URL.
- Dark appearance and hiring-stage reorder/rename/add controls are demonstrations rather than saved preferences.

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
| Firebase Functions  | TypeScript second-generation callable backend and local Functions emulator     |
| `@firebase/rules-unit-testing` | Firestore security-rule tests against the Firebase Emulator Suite       |
| Custom CSS          | Primary visual implementation, layout, responsive states, and component styling |
| Oxlint              | JavaScript and React linting                                                    |

The backend currently exposes one authenticated Firebase callable for connectivity verification; it does not read or write Firestore. Cloud Firestore stores application records, embedded application notes, archive state, application events, preferences, and Google Calendar linkage metadata.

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
4. In **Authentication → Settings → Authorized domains**, ensure `localhost` and the domain used for deployment are listed.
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
3. Create an OAuth client ID for a **Web application** and add the app's local and deployed origins under **Authorized JavaScript origins**. For local Vite development, include `http://localhost:5173` (and any other local host/port actually used). If the consent screen is in testing mode, add the test accounts.
4. Put the client ID (not a client secret) in `.env.local`:

   ```dotenv
   VITE_GOOGLE_CALENDAR_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
   ```

5. Restart Vite and connect Google Calendar from **Settings**. The first authorization creates a dedicated calendar named **Trackline**. If an API request times out during calendar creation, Trackline records an uncertain setup state and will not silently create another calendar; check Google Calendar before explicitly retrying.

If the deployment uses a restrictive Content Security Policy, allow Google Identity Services at `https://accounts.google.com/gsi/client`, its authorization frames at `https://accounts.google.com/gsi/`, and `https://www.googleapis.com` for API requests. A popup-based authorization flow should use the `Cross-Origin-Opener-Policy: same-origin-allow-popups` policy when COOP headers are configured.

Access tokens are kept only in memory and are discarded on expiry, disconnect, sign-out, or account change. Calendar event export is opt-in per new event or an explicit action on an existing event. Event edits are not sent automatically; use **Update Google Calendar** when desired. Removing an exported copy is also a separate action. Deleting a local event leaves its Google Calendar copy untouched and the app warns about this before deletion. Disconnecting does not delete already exported calendar events.

The integration was not verified against a live Google OAuth client or Calendar account as part of local implementation; complete the interactive consent and event-flow checks in a configured environment.

### Cloud Functions and Local Emulators

The `functions/` package uses TypeScript, Firebase Functions v2 callable handlers, and the Node.js 22 runtime. The local Functions endpoint is configured for `us-central1`. The callable `verifyBackendConnection` requires Firebase Authentication and returns only `{ connected: true, authenticated: true }`; it accepts no meaningful client data and does not access Firestore.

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

No formatting script is currently defined in `package.json`, and Oxfmt is not installed. The available npm scripts are `dev`, `build`, `lint`, and `preview`.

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
│   │   └── auth-context.ts
│   ├── lib/
│   │   └── firebase.ts
│   ├── dev/
│   │   └── BackendConnectionCheck.tsx
│   ├── assets/
│   │   ├── hero.png
│   │   ├── react.svg
│   │   └── vite.svg
│   ├── components/
│   │   └── Icon.tsx
│   ├── data/
│   │   ├── prototype.ts
│   │   └── timezones.ts
│   ├── hooks/
│   │   ├── useAuth.ts
│   │   ├── useApplications.ts
│   │   ├── useDismissibleMenu.ts
│   │   └── useSingleColumnBoard.ts
│   ├── services/
│   │   └── applicationService.ts
│   ├── types/
│   │   └── application.ts
│   ├── utils/
│   │   ├── applications.ts
│   │   └── format.ts
│   ├── App.tsx
│   ├── App.css
│   ├── index.css
│   └── main.tsx
├── index.html
├── firebase.json
├── firestore.rules
├── package.json
├── package-lock.json
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
└── vite.config.ts
```

### Main directories

- `src/App.tsx` — Application state, navigation, dashboard composition, dialogs, drawers, archive, and settings behaviors.
- `src/contexts/AuthContext.tsx` and `src/hooks/useAuth.ts` — Firebase auth state, Google sign-in, and sign-out.
- `src/hooks/useApplications.ts` and `src/services/applicationService.ts` — UID-scoped Firestore subscriptions, document creation, edits, and stage-history updates.
- `src/lib/firebase.ts` — Validates Vite environment configuration and initializes the shared Firebase app, Authentication, Firestore, and Functions instances, with explicit development-only emulator connections.
- `src/services/backendConnectionService.ts` — Typed client wrapper and safe error messages for the authenticated connectivity callable.
- `src/dev/BackendConnectionCheck.tsx` — Manually invoked connectivity diagnostic shown only in development when emulator mode is enabled.
- `functions/src/` — TypeScript Firebase Functions v2 handlers and one-time Admin SDK initialization.
- `firestore.rules` — User-owned application authorization and document validation.
- `firebase.json` — Firebase CLI mapping for Firestore rules, Functions runtime, and loopback-only Auth, Firestore, Functions, and Emulator UI endpoints.
- `src/components/` — Shared reusable presentation components. It currently contains the icon component.
- `src/data/` — Seed applications and common time-zone values.
- `src/hooks/` — Reusable hooks for menu dismissal and mobile board behavior.
- `src/types/` — Shared TypeScript types for applications, stages, notes, pages, and modals.
- `src/utils/` — Application hydration/persistence helpers and date and time-zone formatting.
- `src/index.css` — Tailwind entry point and the custom visual system for the application.
- `public/` — Static assets served directly by Vite.
- `vite.config.ts` — React and Tailwind CSS 4 Vite plugins.

Most application-specific UI remains consolidated in `src/App.tsx`. Supporting types, data, hooks, formatting, and icon definitions have been separated into the directories above.

## Application Workflow

1. **Review the board** — Applications are displayed as cards inside their current hiring-stage columns.
2. **Search or filter** — Search by company, role, or location, or filter the board by hiring stage.
3. **Add an application** — Use the Add application dialog for manual entry, or open the prototype Quick Add flow for simulated URL import.
4. **Update progress** — Move an application by drag-and-drop on desktop or by changing its stage in the application controls.
5. **Open application details** — Review the overview, add or edit notes, inspect stage history, and open the event form.
6. **Record context** — Use notes for recruiter conversations, preparation, assessments, interviews, or follow-up details.
7. **Archive inactive opportunities** — Archive applications persistently, restore them to the same stage, or permanently delete them from the Archive page.
8. **Configure preferences** — Adjust the daily goal and time zone through Settings.

## Data Management and Persistence

Trackline uses Firebase Authentication for identity and Cloud Firestore for application records. Application documents are stored at `users/{uid}/applications/{applicationId}` and the Firestore listener is the source of truth for the board.

- Firestore document IDs are the canonical application IDs. Documents include a stable `stageId` alongside the existing display label, a date-only `date` string, Timestamp-valued stage history, and server-generated `createdAt`/`updatedAt` metadata.
- Applications created by the current client include `isArchived: false`, `archivedAt: null`, and `archiveToken: null`. Legacy documents without these fields are treated as active. `archiveToken` is an opaque per-archive operation identifier used to prevent a stale Undo action from restoring a later archive operation.
- Archiving/restoration updates only archive metadata and `updatedAt`; the hiring stage, stage history, application ID, notes, and other application fields are retained. `archivedAt` and `updatedAt` are server-generated Firestore Timestamps. Permanent deletion is only exposed for archived applications and deletes the application document and its event subcollection; notes and stage history are stored inline.
- Firestore rules deny unauthenticated access, enforce UID ownership, validate required application fields and stages, preserve original creation timestamps, require the note count to match the embedded note collection, limit each collection to 100 notes, validate archive metadata and server timestamps, and allow deletion only for archived documents.
- Notes are stored in the application's existing `noteEntries` array at `users/{uid}/applications/{applicationId}`. Each entry has a stable `id`, optional `title`, required `body`, `createdAt` Firestore Timestamp, and nullable `editedAt` Firestore Timestamp. The `notes` field is maintained as the collection count and derived from the collection when applications are loaded.
- Creating, editing, and deleting notes runs a Firestore transaction against the owning application document. Only note fields, the note count, and the application's `updatedAt` are written; concurrent changes to the document are retried by Firestore. Note timestamps are client-generated Firestore Timestamps because server timestamp transforms cannot be used inside embedded array entries; application `updatedAt` continues using a server timestamp.
- Firestore Security Rules enforce ownership, note-count consistency, and the collection-size limit. Rules do not validate each embedded note's individual fields; the client validates required body text and the 120-character title / 5,000-character body limits. Deploy the updated rules with the Firebase CLI command below before using persistent notes.
- Preferences are stored at `users/{uid}/settings/preferences` and protected by owner-only Firestore rules.
- Existing unscoped prototype application data is left untouched and is not imported into Firestore.
- Archive state is stored on the application document, so it synchronizes across sessions and devices. Restoration returns the same application document to its existing stage. Permanent deletion removes only the selected archived document and associated event subcollection documents.
- Daily goal progress and appearance settings remain incomplete; Calendar integration metadata and application events are stored in Firestore.
- Google Calendar connection metadata is stored at `users/{uid}/settings/googleCalendar`; browser access tokens are never persisted.
- Applications, application events, preferences, and archive changes synchronize between devices when signed into the same Firebase account. Google access tokens are not stored.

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

Trackline is an active university final-project implementation. Google authentication, Firestore-backed application records and events, persisted stage movement, structured application notes, archive management, and optional manual Google Calendar exports are implemented. Daily goal progress and several settings remain demonstration-only or browser-local.

The Firebase project must have Authentication and Firestore configured, and the security rules must be deployed before cloud application management works.

## Roadmap

- [x] Add real authentication and Google sign-in.
- [x] Persist job applications and stage movements in Cloud Firestore.
- [x] Persist structured application notes in Cloud Firestore.
- [x] Add optional, explicit Google Calendar export, update, and removal actions for application events.
- [ ] Replace simulated URL import with reviewed job-posting data extraction.
- [x] Add application editing for supported job details.
- [x] Persist application archiving and restoration in Cloud Firestore.
- [x] Permanently delete archived applications with ownership and archive-state checks.
- [ ] Implement custom stage creation, reordering, and renaming.
- [ ] Derive daily goal progress from persisted user actions.
- [x] Persist application-level event state and time-zone-aware schedules in Firestore.
- [ ] Expand automated tests for state transitions and persistence.
- [ ] Continue accessibility improvements, including dialog focus management and complete keyboard workflows.
- [ ] Add a browser extension or listing-capture workflow for faster application entry.

## Academic Context

Trackline originated as a React and TypeScript university final project focused on helping users organize a job search more consistently. The implementation emphasizes a clear user workflow, responsive interface design, Firebase-backed application data, and a structure that can support future integrations.
