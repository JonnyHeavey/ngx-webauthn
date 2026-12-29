# ngx-webauthn demo

An Angular Material app that calls the `ngx-webauthn` library. It runs in two modes, and the page says which one is active.

## Modes

**Local simulation** is the default, and the only mode on a host other than `localhost`, such as GitHub Pages. The browser makes the challenge and calls the authenticator, and nothing checks the response. The demo shows no "verified" state in this mode. A real app must not do this: its server must make each challenge, accept it once and verify the response (WebAuthn Level 3, section 13.4.3). On the loopback IP addresses `127.0.0.1` and `[::1]` the demo offers no mode (see [Run it](#run-it)).

**Backend mode** is offered on `localhost`. The demo asks the demo backend (`apps/webauthn-backend`, at `http://localhost:3001`) for the options, runs the ceremony, and posts the response back. The demo shows success, and the username the backend names on sign-in, only after the backend verifies the response: the challenge, origin, relying party id and user verification, and on sign-in the signature. The backend requires user verification, so backend mode needs an authenticator that can verify you, with a PIN or biometric for example. A rejection shows the backend's reason and no success message. The backend keeps its credentials in memory, so a restart clears them.

In backend mode a username holds one passkey: registering a username that already has one is refused, and the demo says to sign in with it or pick another username. A real app adds further passkeys only from an authenticated session, which this demo does not have.

The browser creates a passkey before the backend verifies it, so the authenticator can hold a passkey that the backend does not know. The causes are:

- A registration in local simulation or on the Direct Options tab.
- A rejected registration.
- A backend registration cut short by a mode switch.
- A backend restart.

The browser may still offer such a passkey for sign-in, and the backend then rejects it as an unknown credential. A stored credential's Authenticate button names that credential when it asks for the sign-in options. There the backend refuses the options, before the browser is asked for a passkey. In both cases the demo gives likely causes. It suggests that you register in backend mode under a username that has no passkey there. It also suggests that you remove the old passkey in the browser's or system's passkey manager.

Where the browser has the WebAuthn Signal API, the demo also calls `PublicKeyCredential.signalUnknownCredential`, so that the browser can remove the unknown passkey. The call follows a rejected registration or either unknown-credential refusal. It passes the relying party id from `app.config.ts` and the credential id. Whether the demo signals a passkey depends on its stored list:

| The passkey in the stored list                                                                               | Signalled |
| ------------------------------------------------------------------------------------------------------------ | --------- |
| Recorded as verified by the backend                                                                          | Yes       |
| Registered in local simulation or on the Direct Options tab, or stored with no record                        | No        |
| Not in the list, for example removed on the Manage Credentials tab, or not saved and the page since reloaded | Yes       |

A passkey that is not signalled is explained and left in place. Where the browser does not have the API, or refuses the signal, the demo does nothing more.

If the browser refuses the write to `localStorage` (a full quota, for example) after a passkey is created, the demo says that the passkey could not be saved to the list. The open tab still lists it until a reload.

In backend mode the demo checks `GET /api/health` on entry and every 30 seconds, and stops when you leave the mode. The status reads "Checking backend" until the first reply, then "Backend Connected", or "Backend Disconnected" once a check has failed. Local simulation makes no health requests.

## Run it

```bash
# Backend mode only: start the backend in its own terminal
npm run backend:start

# Serve the demo; local simulation needs nothing else
npx nx serve demo
```

Open `http://localhost:4200`. The backend accepts that origin by default, and the demo's relying party id on localhost is `localhost`. WebAuthn needs a secure context, which `localhost` counts as.

WebAuthn cannot use an IP address as the relying party id. If you open the demo at `127.0.0.1` or `[::1]`, it shows only a link to the same page on `localhost`.

## What the tabs do

- **Preset Registration:** registers a credential under the username and display name you enter, with the `passkey` preset. In local simulation the demo builds the options with `buildRegistrationOptions` and a random user handle. In backend mode it calls `registerRemote`. The button shows a pending state while the ceremony and the verification run.
- **Preset Authentication:** signs in with one stored credential, or with any. Local simulation uses `buildAuthenticationOptions`; backend mode calls `authenticateRemote`. Where the browser reports passkey autofill (conditional mediation), the tab also shows a username field marked `autocomplete="username webauthn"`; browsers without autofill do not show the field. See "Passkey autofill" below.
- **Manage Credentials:** lists the credentials stored in the browser's `localStorage`, and removes one or all of them. This list is the demo's own record of what it registered, including whether the backend verified the registration; it is not read from the authenticator.
- **Direct Options:** registers and signs in with options built from the form fields, in their JSON form with base64url ids. The relying party comes from the application config (`app.config.ts`), the user handle is random, and the exclude list holds the ids of the stored credentials of the same username (the demo does not store the random handle, so the username identifies the account), while the sign-in allow list holds every stored credential id, as they are. These calls always run in local simulation, whatever the mode. The credential is stored under the username and display name of this tab.

**Passkey autofill.** The demo starts the autofill request only when the username field gets focus, never on page load or on a mode switch. The browser then offers the passkeys saved for the site; picking one signs in without a button, and in backend mode the backend verifies the result as for any other sign-in. In backend mode the demo starts the request only while the backend is confirmed healthy, so a backend that is down gets no unprompted request; the field says so, and the request starts once the backend connects if the field still has focus. Another ceremony, a mode switch, or the backend ceasing to be confirmed healthy cancels the pending request. When the request may run again, it starts again if the field still has focus, and otherwise on its next focus.

After an autofill sign-in, or a request that ended, the next focus starts a new one. A request the user dismissed, or that timed out, ends without a message; any other failure shows under the field, not as an error message. A shown failure is cleared by the next request, a ceremony, a mode switch, or the backend becoming or ceasing to be confirmed healthy.

The browser support card shows whether WebAuthn, a platform authenticator and passkey autofill are available. While a ceremony runs, the register and sign-in buttons on every tab are disabled, because the browser refuses a second WebAuthn request while one is pending; the button that started it shows the pending state, and on Preset Authentication every sign-in button does. A pending passkey autofill request disables nothing.

Switching mode clears the shown results, dismisses an open message, and drops any result, message, error or browser signal from a ceremony that was still running at the switch. A local registration still saves its credential. A backend registration does so only if its response was already sent at the switch and the backend verifies it. The result of the last ceremony is shown as JSON, titled "verified by the backend" only when the backend verified it.

## Requirements

- A browser with WebAuthn.
- A secure context (HTTPS, or `localhost`), at a domain name and not an IP address.
- An authenticator, built in or external.

## Development

```bash
npx nx serve demo      # serve the demo
npx nx test demo       # run the demo's unit tests
npx nx build demo      # production build
```
