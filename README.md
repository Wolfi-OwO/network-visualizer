<p align="center"><img src=".github/brand/cover.png" alt="network-visualizer" width="100%"></p>

<div align="center">

# <img src=".github/brand/icon.svg" width="32" height="32" alt=""> NetViz — Network Visualizer & Simulator

**Design, visualize and _simulate_ real enterprise networks in your browser.**
Build topologies with drag-and-drop, watch live packets flow hop-by-hop, inspect traffic like Wireshark, and calculate subnets — all in one tool.

**[Try the live demo — netviz.woofi-developments.at](https://netviz.woofi-developments.at)**

[![Lint](https://github.com/Wolfi-OwO/network-visualizer/actions/workflows/lint.yml/badge.svg)](https://github.com/Wolfi-OwO/network-visualizer/actions/workflows/lint.yml)
[![CI](https://github.com/Wolfi-OwO/network-visualizer/actions/workflows/ci.yml/badge.svg)](https://github.com/Wolfi-OwO/network-visualizer/actions/workflows/ci.yml)
[![Container scan (Trivy)](https://github.com/Wolfi-OwO/network-visualizer/actions/workflows/container-scan.yml/badge.svg)](https://github.com/Wolfi-OwO/network-visualizer/actions/workflows/container-scan.yml)
[![Release](https://img.shields.io/github/v/release/Wolfi-OwO/network-visualizer?label=release&color=blue)](https://github.com/Wolfi-OwO/network-visualizer/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)
[![codecov](https://codecov.io/gh/Wolfi-OwO/network-visualizer/graph/badge.svg?token=7YTR0GKYJI)](https://codecov.io/gh/Wolfi-OwO/network-visualizer)
![Visitors](https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/Wolfi-OwO/Wolfi-OwO/main/traffic/badges/network-visualizer.json)

[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-2.1-4baaaa.svg)](CODE_OF_CONDUCT.md)
[![Good first issues](https://img.shields.io/github/issues/Wolfi-OwO/network-visualizer/good%20first%20issue?color=7057ff&label=good%20first%20issues)](https://github.com/Wolfi-OwO/network-visualizer/labels/good%20first%20issue)
[![Open issues](https://img.shields.io/github/issues/Wolfi-OwO/network-visualizer)](https://github.com/Wolfi-OwO/network-visualizer/issues)
[![Contributors](https://img.shields.io/github/contributors/Wolfi-OwO/network-visualizer)](https://github.com/Wolfi-OwO/network-visualizer/graphs/contributors)
[![Discussions](https://img.shields.io/github/discussions/Wolfi-OwO/network-visualizer)](https://github.com/Wolfi-OwO/network-visualizer/discussions)

![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=black)
![Vite](https://img.shields.io/badge/Vite-646cff?logo=vite&logoColor=white)
![Node](https://img.shields.io/badge/Node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?logo=mongodb&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-single_image-2496ED?logo=docker&logoColor=white)

</div>

![NetViz in action — the overview with its live capture rate, the network builder, the packet capture and the CIDR calculator](organizational/screenshots/netviz-demo.gif)

<div align="center"><sub>A 35-second tour of the live site: the overview with its live capture rate, the network builder with the sample network, the packet capture and the CIDR calculator.<br/>Also available as <a href="organizational/screenshots/netviz-demo.mp4">full-resolution video</a> (60 fps).</sub></div>

## Features

### Dashboard

![NetViz overview — a greeting, the saved network drawn to scale, the live capture rate and the tools](organizational/screenshots/page/dashboard.png)

- A greeting by time of day (with your first name when signed in, an anonymous note when not), the saved network drawn to scale from its own coordinates, a live capture rate fed from the packet stream, a protocol bar and quick access to every tool.

### Network Builder

![Network Builder — live topology with hop-by-hop packet flow](organizational/screenshots/page/network-builder.png)

- **Drag-and-drop canvas** (powered by React Flow) with 25+ device types across categories: routers, L2/L3 switches, firewalls, IDS/IPS, VPN gateways, load balancers, reverse proxies, API gateways, servers (DNS, DHCP, mail, file, database, VM host), NAS/storage, endpoints (PC, laptop, phone, printer, IoT) and Internet/ISP/cloud.
- **Clean line-icon set** (no emoji), color-coded per role, with per-device **hardware/capabilities** (NIC, Wi-Fi card, CPU/RAM…).
- **Connect from any side** of a device; name & configure links (label, bandwidth, latency, up/down) and pick the **cable**: copper CAT 5e to CAT 8, or fibre (LWL) multimode and singlemode, each with a typical default speed.
- **Wi-Fi radios**: access points, mesh routers and satellites can be solo, dual, tri or quad band. More bands keep more speed under load, and from three bands on one radio is reserved as a dedicated mesh backhaul.
- **The neighbourhood** is the starting network for every new workspace: a company, three homes, two providers and the power line between them.
- **Per-device power button** — switch a device on and it **automatically broadcasts DHCP (DORA)** and gets an address. Power something off and traffic correctly stops crossing it.
- **Live, concurrent traffic simulation** — many labelled packets (DNS, HTTPS, SMTP, SQL, DHCP…) animate in parallel, in real time. DNS lookups precede server requests, just like real life.
- **Send-a-packet trace**: hop-by-hop path with routing (longest-prefix match), **firewall ACLs** (ingress/egress + implicit deny), **NAT** at the Internet edge, **TTL**, **VLAN isolation** and **subnet segmentation** enforcement, plus clear block reasons.
- **Resizable inspector**, **Undo/Redo** (`Ctrl+Z` / `Ctrl+Shift+Z`) and **autosave** to local storage.
- **Guided build tutorial** that teaches the whole workflow step-by-step.
- **Device command line** — `ping`, `tracert`, `ipconfig`, `arp -a` and `ndp -a` on a PC, server or router, with the packets moving on the canvas and the session downloadable as `.pcap`.
- **Laptop and PC screen**: open a computer to get a desktop with a command prompt, network settings (address, gateway, DNS, Wi-Fi networks in range) and a browser that loads pages from web servers in your drawing. What you change there changes the simulation, so you can fix a repair ticket from the computer itself. It imitates a desktop; it does not run a real operating system.
- **Fix-the-network tickets** — six broken networks (subnet mask, gateway, duplicate address, firewall rule, route, IPv6), checked automatically.
- **Share by link** — a short link to a copy stored on the server (deletable; you pick when it expires: up to 90 days without an account, longer or never when signed in), or a long link that carries the network itself and stores nothing. No account needed to open either.
- **My network** — run one line on Windows (PowerShell), macOS or Linux and your home network appears as a tree in the tab you copied the line from: device names and types, mesh points, switches and powerline adapters, cable or Wi-Fi. To see what hangs where, the script asks your router, mesh or switch and needs its password, typed in your terminal. It can read Netgear Orbi, FRITZ!Box, UniFi, ASUS, Linksys, TP-Link Deco and Omada, OpenWrt, MikroTik, Keenetic, Huawei, Xiaomi, Synology, Ruckus Unleashed, devolo, Freebox, Orange Livebox, Sagemcom and Vodafone routers, and managed switches with SNMP (`--snmp`). A Freebox needs no password: you allow the access on the box. eero only works through eero's own servers, so the script asks before it signs in there with a code. I could only test Netgear Orbi on real hardware. For OpenWrt and MikroTik I tested the login and reading on their real software, without Wi-Fi devices. The others are tested with made-up answers, so please open an issue if yours is drawn wrong. A Vodafone router often only says Wi-Fi or cable, and a Sagemcom router only knows its own radios and sockets. Google Nest cannot be read. Sonos speakers that connect through a soundbar are shown under it. Simple switches and extenders of another brand do not answer either, but the scan can sometimes tell that one is there, for example when your router reports several devices on one socket. It then draws an unseen switch, access point or extender. Anything it is not sure about is marked with `?`. You can drag it into place, and the next scan keeps that. Only scan a network you own or may look at.
- **Leaderboard** — repair tickets are timed from the first time you open them; only that first fix is ranked. Guests and signed-in users appear only if they type a name.
- **IPv6** next to IPv4: link-local and router-advertised (SLAAC) addresses, neighbor discovery, `ping -6`. IPv6 routes between routers are assumed to be learned dynamically.
- **Installable (PWA)**: the app opens offline and offers a reload when a new version is out.

### Packet Capture (Wireshark-style)

![Packet capture — live SSE stream, protocol filters, hex dump](organizational/screenshots/page/packet-capture.png)

- Download any capture as **`.pcap`** and open it in Wireshark.
- Live packet stream over **Server-Sent Events**, protocol tree, hex dump, statistics. The list is virtualised and batched, so captures of tens of thousands of packets stay smooth; scrolling up pauses auto-scroll and returning to the bottom resumes it.
- **16+ protocols** generated realistically (HTTP, TLS, DNS, mDNS, DHCP, ARP, ICMP, TCP, UDP, STP, NTP, LLDP, SNMP, OSPF, SSDP, SIP) with **per-protocol on/off toggles**.

### CIDR Calculator

![CIDR calculator — subnet math, binary view and address-space map](organizational/screenshots/page/cidr-calculator.png)

- Subnet / network / broadcast / host math, binary view, subnet splitter, and supernet (route summarization) with strict input validation.

### Accounts, roles & administration

![Admin console — user & role management, audit log, system metrics](organizational/screenshots/page/admin-console.png)

- **Sign in with Google or Microsoft** (OAuth 2.0 with CSRF-protected state), or a password-less **dev login** for local use. Sessions are signed JWTs in an `httpOnly` cookie.
- **Role-based access control** — `admin` / `editor` / `viewer`; the first account to sign in becomes admin. Per-user, isolated network workspaces.
- **Admin console** for user & role management, an **audit log** of mutating actions (TTL-expired), and **system metrics**.
- A cookie-consent banner gates non-essential cookies, and self-service GDPR export/delete lives under `/api/me` — see [PRIVACY.md](PRIVACY.md), [IMPRESSUM.md](IMPRESSUM.md) and [TERMS_OF_USE.md](TERMS_OF_USE.md).

## Tech stack

| Layer    | Tech                                                                                                  |
| -------- | ----------------------------------------------------------------------------------------------------- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, React Flow (`@xyflow/react`), Recharts, lucide-react, axios |
| Backend  | Node.js, Express 4, TypeScript, MongoDB + Mongoose, Server-Sent Events, terminus (health checks)      |
| Auth     | OAuth 2.0 (Google / Microsoft), JWT session cookies, role-based access control, rate limiting         |
| Tooling  | ESLint, `tsc`, Mocha + Supertest + c8, GitHub Actions, Docker                                         |

The HTTP API is **RESTful (Richardson Maturity Model level 3)**: plural resource URLs (`/api/networks`, `/api/packets`, `/api/capture`, `/api/cidr`), correct verbs/status codes (`201 Created` + `Location`, `204 No Content`), and **HATEOAS** `_links` on every JSON representation — except the GDPR data-export download and the plain-text device/topology config exports, which are attachments/binary-shaped responses, not hypermedia resources. `GET /api` is the hypermedia entry point. Every route also answers `HEAD` and a real `OPTIONS` (a per-route `Allow` header, or a genuine `404` for a path that doesn't exist — CORS preflight no longer swallows this). Authentication endpoints live under **`/auth`** (sign-in is a browser redirect flow, not an API resource). Liveness/readiness probes are exposed at `/api/live` and `/api/ready`.

## Getting started

### Prerequisites

- **Node.js ≥ 22** (CI and the image use Node 24) and **npm**
- **MongoDB** — run one locally with `docker run -p 27017:27017 mongo:7` (or use the bundled `docker compose -f infrastructure/docker-compose.yml up mongo`). Override the connection with `MONGODB_CONNECTION_STRING` (default `mongodb://localhost:27017/netviz`). The backend seeds a demo "Enterprise Network" topology on first start.

### Run in development

The app has two parts — run each in its own terminal.

**1) Backend** (REST API + packet stream on **:8080**, needs MongoDB running)

```bash
cd application
npm install
npm run dev
```

**2) Frontend** (Vite dev server on **:5173**, proxies `/api` and `/auth` -> `:8080`)

```bash
cd application/client
npm install
npm run dev
```

Then open **<http://localhost:5173>**.

### Run the full stack with Docker Compose

```bash
cp .env.example .env       # adjust secrets first
docker compose -f infrastructure/docker-compose.yml up --build
```

This starts MongoDB and the backend container (which also serves the built SPA) on **<http://localhost:8080>**. The `docker-compose.yml` lives in `application/`, so run Compose from there. Scripts, layout and the full configuration reference live in [application/README.md](application/README.md).

## Project structure

```text
network-visualizer/
├─ application/                 # Express + TypeScript backend (REST + SSE)
│  ├─ src/
│  │  ├─ routes/                # express.Router per resource: auth, users, networks, packets, capture, cidr, audit, metrics
│  │  ├─ handlers/              # request handlers (controllers) per route
│  │  ├─ services/              # business logic: packet-simulator, packet-sender, cidr, auth, metrics, versions, validation
│  │  ├─ db/                    # MongoDB: connection, models/, network-service (repository), seed
│  │  ├─ middlewares/           # auth (sessions + roles), audit, rate-limit, request-logger, error-handler
│  │  ├─ lib/                   # logger, HTTP error classes, hateoas links, health-checks, jwt
│  │  ├─ config/                # environment-driven configuration
│  │  ├─ types/                 # shared domain types (packet, network, cidr)
│  │  └─ app.ts                 # express app assembly (CORS, body parsing, routes, SPA serving)
│  ├─ server.ts                 # entrypoint (config validation, DB connect + seed, health checks)
│  ├─ tests/                    # Mocha + Supertest suite (in-memory MongoDB)
│  ├─ .env.example · README.md
│  │
│  └─ client/                   # React + Vite frontend (kebab-case, explicit import extensions)
│     ├─ src/
│     │  ├─ pages/              # one folder per page (dashboard/, network/, packets/, cidr/, admin/, auth/)
│     │  ├─ components/ · layouts/ · hooks/ · context/
│     │  ├─ lib/api/            # axios API client (one module per backend resource)
│     │  ├─ config/ · styles/ · types/
│     ├─ vite.config.ts         # dev proxy  /api and /auth -> http://localhost:8080
│     └─ README.md
├─ infrastructure/              # Dockerfile, compose files, deploy and staging scripts
├─ organizational/              # use cases, screenshots, release scripts
├─ .github/workflows/           # lint.yml · ci.yml (build + test) · package.yml · deploy.yml · staging-main.yml · release.yml
├─ CONTRIBUTING.md · SECURITY.md · SUPPORT.md · CODE_OF_CONDUCT.md · CHANGELOG.md · LICENSE
└─ README.md
```

> The backend lives in `application/` and the frontend in `application/client/` — two independent npm packages, organized into clear enterprise layers (routes / handlers / services / db / middlewares / lib / config on the server; pages / components / layouts / lib / config / hooks on the client). All filenames are lowercase kebab-case and every import carries its explicit extension, so the project builds identically on case-sensitive (Linux) filesystems.

## Testing & quality

```bash
cd application
npm run lint          # ESLint
npm run typecheck     # tsc (no emit)
npm run build          # compile
npm test               # Mocha + c8 — unit + integration
```

A real run on 2026-09-27: **83 tests passing, 89.3% line coverage** (`.c8rc.json` gates the build at 80% lines; nothing else is enforced). It uses an in-memory MongoDB by default, or `MONGODB_CONNECTION_STRING` if reachable. HTML coverage is written to `application/coverage/`. Frontend scripts (`lint`, `typecheck`, `build`) live in [application/client/README.md](application/client/README.md).

## CI/CD — GitHub Actions

The pipeline is split into atomic workflows, each runnable on its own:

| Workflow                                       | Trigger                               | What it does                                                                                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`lint.yml`](.github/workflows/lint.yml)       | push / PR                             | ESLint for server and client                                                                                                                                                                                                                                                                                                        |
| [`ci.yml`](.github/workflows/ci.yml)           | push / PR / release                   | Type-check + build + backend tests (in-memory MongoDB); posts a coverage-report comment on PRs, uploads the `client-dist` artifact, and uploads coverage to Codecov. Reusable — the release pipeline runs it as its test stage                                                                                                      |
| [`package.yml`](.github/workflows/package.yml) | release / staging / manual            | Builds the client + Docker image, pushes it to ACR                                                                                                                                                                                                                                                                                  |
| [`deploy.yml`](.github/workflows/deploy.yml)   | release (via `release.yml`) or manual | SSHes into the VPS with the new image tag; the box pulls it into whichever of the two blue-green slots (`netviz-blue` / `netviz-green`, defined in [infrastructure/docker-compose.prod.yml](infrastructure/docker-compose.prod.yml)) is idle, waits for it to report healthy, then swaps Caddy's upstream — also your rollback tool |
| [`release.yml`](.github/workflows/release.yml) | **publishing a GitHub Release**       | **The whole release.** Sets every version file to the tag, lands that on `main` as a commit authored by you, re-points the tag at it — then runs **test -> package -> deploy production (gated)**. Pushes to `main` ship nothing; a bare tag does nothing.                                                                          |

### Pull-request lifecycle

`main` is protected: a change reaches it only through a reviewed PR that passes checks. After the merge it goes through two more environments before production.

```text
open PR -> checks + coverage comment -> review -> merge -> CI with the `testing` environment -> `staging` (automatic) -> release -> `production` (owner gate)
```

- **Tests / coverage** — `ci.yml` and `lint.yml` run on every PR; the required checks must be green before merge. `ci.yml` also posts the coverage report as a sticky comment.
- **Testing and staging** — after the merge, `ci.yml` builds the image and boots it against a real Mongo (`testing`); when that is green, `staging-main.yml` deploys the same commit to `staging.netviz.woofi-developments.at` (noindex, own database, never the production one).
- **Review + merge** — the branch rule requires **1 approving review** and resolved conversations; direct pushes to `main` are blocked. Admins can still merge their own PRs (so a solo maintainer isn't locked out).

### Release -> production

**Releases are fully automatic — nobody types a version number and nobody creates a tag by hand.**

You pick the version and you pick the moment. Merging a PR into `main` ships nothing, and pushing a bare **tag** does nothing either — a tag is just a pointer. **Publishing a GitHub Release is the release**, and it is the only thing that moves production traffic:

```text
merge PRs to main -> nothing ships
                                    |
                  (you draft a Release, tag v2.5.0, publish)
                                    v
        set all version files to 2.5.0 -> commit to main as YOU
                                    |
                        re-point tag v2.5.0 at that commit
                                    |
                                    v
                     test -> package -> [approval] -> deploy: netviz (blue-green swap on the VPS)
```

That last step is the subtle one. A tag points at a commit, and when you publish `v2.5.0` that commit still says the old version in `package.json` — nothing has bumped it yet. So the pipeline bumps first and then **moves the tag onto the bumped commit**, and everything downstream builds from the moved tag. The tag, the release and the source therefore always agree.

[`organizational/scripts/set-version.mjs`](organizational/scripts/set-version.mjs) writes every version field, and the commit is **authored by you, not a bot**. CI enforces that they never drift with a **Version consistency** check ([`organizational/scripts/check-version-sync.mjs`](organizational/scripts/check-version-sync.mjs)).

Production is still gated by the `production` environment's **required-reviewers** rule, so a maintainer approves the promotion. `deploy.yml` then SSHes into the VPS, which pulls the new tag into the idle blue-green slot, **waits for it to report healthy, and only then swaps Caddy's upstream** — a slot that fails to boot never gets users, and the slot it replaced stays available for a one-command rollback (dispatch `deploy.yml` with an older tag). The coverage badge at the top of this README is served by Codecov, which CI uploads the lcov report to on every build.

## Documentation

| Document                                                        | What it covers                                                         |
| --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [organizational/use-cases/](organizational/use-cases/README.md) | Use-case diagrams & descriptions (actors, flows, UML) + requirements   |
| [application/README.md](application/README.md)                  | Backend package: layout, scripts, configuration                        |
| [application/client/README.md](application/client/README.md)    | Frontend package: layout, scripts, dev proxy                           |
| [SECURITY.md](SECURITY.md)                                      | Security model and how to report a vulnerability                       |
| [SUPPORT.md](SUPPORT.md)                                        | Where to ask questions and how to get help                             |
| [CONTRIBUTING.md](CONTRIBUTING.md)                              | Development workflow, quality gates, PR conventions                    |
| [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)                        | Community standards for participating in this project                  |
| [CHANGELOG.md](CHANGELOG.md)                                    | Notable changes per release (your release notes, prepended on publish) |

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md) for a full,
screenshot-by-screenshot walkthrough of forking, branching, and opening a pull
request, plus the development workflow, quality gates, and PR conventions. Bug
reports and feature requests use the [issue templates](.github/ISSUE_TEMPLATE),
and general questions belong in
[Discussions](https://github.com/Wolfi-OwO/network-visualizer/discussions).
Everyone participating is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Found a vulnerability? Please follow the [security policy](SECURITY.md) — do not open
a public issue.

## License

Released under the **MIT License** — see [LICENSE](./LICENSE).
