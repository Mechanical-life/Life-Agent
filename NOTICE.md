# NOTICE — open-source boundary

Life-Agent is open source. This file draws the one line that remains:
code is open; data and secrets are not.

## Open source (MIT, see LICENSE)

Everything in this repository: documentation, the skills under
`skills/`, the self-developed tools under `tools/`, the client
application source under `apps/` (Life, Life Explore, the Cloud Space
shell, and the Windows shell), the server framework source under
`server/`, and the web/site source under `sites/` (including the
store, payment-integration, and Telegram-bridge code). Per-app NOTICE files list third-party
components and their licenses; those components are fetched from
upstream at build time and are not vendored here. The Cloud Space
virtual-space engine and the production host UI coupled to it are not
in this repository (see `apps/cloud-space/NOTICE`).

## Not open source

The following are **not** covered by the MIT license and their source
is not in this repository:

- User data and other production data
- API keys, credentials, tokens, and merchant/payment secrets
- Production configuration values (endpoints, identifiers, allowlists)
- Signing keys

The code that reads these values is open source; the values
themselves are never published. Self-hosters supply their own
configuration and keys. Hosted instances and binary release artifacts
(for example Android APK or desktop installers attached to a GitHub
Release) are provided under the same MIT license for the code in this
repository.

## Third-party components

Third-party engines and libraries (for example browser engines or
virtual-space engines used by companion apps) remain under their own
licenses. They are referenced as external dependencies, never vendored
into this repository, and each release lists the third-party components
it contains with their licenses.

## Release artifacts

Every release artifact is secret-scanned before publishing and ships
with a SHA-256 checksum. Where a platform supports code signing, the
signing identity is stated in the release notes. See
[docs/releases.md](docs/releases.md).
