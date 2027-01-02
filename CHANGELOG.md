## [v2.42.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.42.3) — 2027-01-02

Dashboard icons are plain, the canvas is saved when the page is closed, and the privacy policy names the right cookie setting.

## [v2.42.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.42.2) — 2027-01-02

Corrected the privacy policy and imprint. Wide tables on the legal pages scroll on phones.

## [v2.42.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.42.2) — 2027-01-02

Corrected the privacy policy and imprint. Wide tables on the legal pages scroll on phones.

## [v2.42.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.42.1) — 2027-01-02

The imprint, privacy policy and terms are now readable, and the privacy policy names the Austrian law for cookies.

## [v2.42.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.42.0) — 2027-01-02

## What's new

* **Laptop and PC screen**: select a computer and open it. You get a command prompt, the network settings and a web browser.
* **Fix it from the computer**: change the address, gateway or DNS server there and the network behaves differently. You can solve repair tickets this way.
* **Web browser**: open the pages of web servers in your drawing by name or address. If it does not work, it tells you why.
* **Wi-Fi**: see the networks in range and pick one.
* **nslookup**: a new command in the command prompt.

## [v2.41.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.41.0) — 2027-01-01

## What's new

* **Fix for repair tickets**: you can now change the gateway on PCs, printers, phones and DNS servers. Before this, some tickets could not be solved.
* **Advent calendar**: 24 small network problems with a ranking for each day. It opens on 1 December 2027.
* The network drawing is no longer tiny after you reload in the middle of a ticket.


## [v2.40.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.40.0) — 2027-01-01

## What's new

* **Four more routers**: the network scan can now ask a Freebox, Orange Livebox, Sagemcom or Vodafone router which device is where. I have only tested these with made-up answers, so please open an issue if yours is drawn wrong.
* **Boxes the scan cannot see**: when several devices share one socket, the drawing shows an unseen switch, access point or extender above them.
* **Sonos**: speakers that connect through a soundbar are now shown under it.
* **Your changes stay**: a change you made by hand no longer moves to another device on the next scan.


## [v2.39.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.39.0) — 2027-01-01

## What's new

* **A home page card you can read**: your network is drawn to fit the card, with device names where there is room. The 3D view still loads only when you point at it, tap it or focus it.
* **44 new repair tickets**: the board now has 50, with a new Expert level. The bigger networks often have several faults at once.
* **Closer to a real network**: the simulator now checks the next hop and the return path, needs a DHCP lease before a host can talk, and looks up names through DNS.
* **Staging**: a release can no longer switch staging off while a deploy is still starting it.


## [v2.38.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.38.0) — 2027-01-01

## What's new

* **More makers**: the network scan now also has readers for TP-Link Omada, OpenWrt, MikroTik, Keenetic, Huawei, Xiaomi, Synology, Ruckus Unleashed and eero.
* **eero asks first**: eero boxes tell nothing at home, so the script signs in at eero's servers with a code they send you. It reads your network once and signs out. Press Enter and nothing is sent to eero.
* **Newer ASUS mesh systems**: links over 6 GHz and Wi-Fi 7 are drawn.
* **Two systems, one device**: when two boxes see the same device, the closest one counts.
* **The home page loads faster**.

I could only test Netgear Orbi on real hardware so far. If yours is drawn wrong, please open an issue.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.37.0...v2.38.0


## [v2.37.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.37.0) — 2027-01-01

## What's new

* **Devices hang where they are really connected**: My network now asks your router which access point, satellite or switch each device uses. The old scan could put every device on the same satellite.
* **More makers**: besides Netgear Orbi, the scan has readers for FRITZ!Box, UniFi, ASUS, Linksys, TP-Link Deco, devolo and switches with SNMP. I could only test Orbi on real hardware so far.
* **Unknown stays unknown**: a device nobody can place stays at the router with a question mark. You can move it by hand, and the next scan keeps your change.
* **The result opens in the tab you started from**, sent encrypted, so the scan no longer opens a second one.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.36.4...v2.37.0


## [v2.36.4](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.36.4) — 2026-12-31

## What's new

* **Network scan works again**: the scan script no longer crashes before it can draw anything.
* **No more browser popups** on My network; questions now open in the app's own dialog.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.36.3...v2.36.4

## [v2.36.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.36.3) — 2026-12-31

## What's new

* **TV name cleanup fix** — `55" OLED` and similar model names are now preserved instead of being stripped to empty strings. The cleanup regex still removes TV garbage from branded names (e.g., `Samsung 55" OLED` → `Samsung`), but keeps the full name when it would otherwise be emptied.
* **HTML entity decoding** — `&quot;` and other entities in device names are properly decoded before cleanup.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.36.2...v2.36.3


## [v2.36.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.36.2) — 2026-12-31

## What's new

* **Mesh detection without password** — recognizes Netgear Orbi, Eero, Deco, ZenWiFi, Velop, AmpliFi, Google/Nest Wifi by MAC prefix. Builds proper hierarchy: mesh router as root, satellites attached to it.
* **HTML entity decoding** — `&quot;` and other entities in device names are now properly decoded.
* **TV/model name cleanup** — strips garbage like `55" OLED`, `65 QLED`, `4K UHD TV` from UPnP/mDNS titles.
* **RBE870 / Orbi satellites** now classified as `mesh_satellite` (not generic `repeater`).
* **Layer 3 switches** detected as separate type (`l3switch`).

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.36.1...v2.36.2


## [v2.36.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.36.1) — 2026-12-31

## What's new

* **My network** — run one command on Windows, macOS or Linux (ping sweep, mDNS, SSDP, NetBIOS, reverse DNS, web titles) and the page opens with your network. You no longer paste anything.
* **Devices** — real names and types, drawn as a tree with cable and Wi-Fi lines. Drag a device onto the one it connects to.
* **Netgear / Orbi** — with the router admin password it reads which access point each device uses, whether it's on a cable, the Wi-Fi band (2.4/5/6 GHz) and the mesh backhaul type (dedicated/shared).
* **Managed switches** — with `--snmp COMMUNITY` it walks the bridge table and hangs each device on the nearest port.
* **Smooth** — devices glide to new places, the side panel slides out and back, and `prefers-reduced-motion` is respected.
* **Phone** — only shows "Open this on a computer" with a copy-link button.
* **Toggle drawing** — bottom-right button hides/shows the side panel so you can see the diagram full-width.

I have only tested the scan on Linux. Windows, macOS and the router password step are untested.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.35.0...v2.36.1


## [v2.36.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.36.0) — 2026-12-31

## What's new

* My network is rebuilt. Run one line on Windows, macOS or Linux and the page opens with your network. You no longer paste anything.
* Devices now have their real names and types, and are drawn as a tree with cable and Wi-Fi lines.
* With a Netgear or Orbi password, or SNMP on managed switches, it shows what hangs where. Without them that part is a guess. You can drag devices into place.
* The side panel can be hidden, and changes move smoothly.
* On phones the page asks you to open it on a computer.

I have only tried the scan on Linux. Windows, macOS and the router password step are untested.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.35.0...v2.36.0


## [v2.35.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.35.0) — 2026-12-30

## What's new

* New home page: the next repair ticket is shown large, with a picture of the broken network.
* Leaderboard: repair tickets are timed from the first time you open them, and that first fix is ranked. You only appear if you type a name.
* My network has its own page. Run one command on Windows, macOS or Linux, paste the result and get your home network as a diagram. I have not tried the Windows and macOS commands on those systems.
* Pages keep their layout while they load, so signed-in users no longer see the signed-out page first.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.34.1...v2.35.0


## [v2.34.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.34.1) — 2026-12-30

## Fixed

* Draw my network now says that the Windows command is for PowerShell. It does not work in the old Command Prompt.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.34.0...v2.34.1


## [v2.34.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.34.0) — 2026-12-30

## What's new

* Draw my network: run `arp` or `ip neigh` on your computer, paste the output and get your network as a diagram. The text is read in your browser. It cannot tell what kind of device an address is or how devices are cabled, and it only sees devices your computer has talked to.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.33.0...v2.34.0


## [v2.33.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.33.0) — 2026-12-30

## What's new

* Repair tickets: open a broken network, fix it and let the app check your answer.
* Share a network with a link. A short link saves a copy on the server, and you choose when it expires. Without an account the limit is 90 days. A long link stores nothing.
* A command line on your devices with ping, tracert, ipconfig and arp -a. You can watch the packets move.
* Download a packet capture as a .pcap file and open it in Wireshark.
* IPv6 addresses and neighbor discovery next to IPv4.
* You can install NetViz as an app.

## Fixed

* You can open a device with the keyboard.
* Error messages now say what is wrong, and tell you when the server cannot be reached.
* An open repair ticket stays open after a reload.
* Text is larger on QHD, ultrawide and 4K screens, and the packet table no longer overlaps there.
* Better contrast, larger buttons on small screens and clearer examples in the device settings.

**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.32.0...v2.33.0


## [v2.32.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.32.0) — 2026-12-29

## What's Changed
* closed the gaps a security review found, updated dependencies and moved to Node 24 by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/194


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.31.0...v2.32.0

## [v2.31.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.31.0) — 2026-12-28

## What's Changed
* updated npm packages, patched the three dependency alerts and refused a non-text dev login by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/190
* chore(deps-dev): bump vite from 8.4.5 to 8.4.6 in /application/client in the npm group across 1 directory by @dependabot[bot] in https://github.com/Wolfi-OwO/network-visualizer/pull/191
* chore(release): 2.30.3 by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/192


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.30.2...v2.31.0

## [v2.30.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.30.3) — 2026-12-27

## What's Changed
* updated npm packages, patched the three dependency alerts and refused a non-text dev login by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/190
* chore(deps-dev): bump vite from 8.4.5 to 8.4.6 in /application/client in the npm group across 1 directory by @dependabot[bot] in https://github.com/Wolfi-OwO/network-visualizer/pull/191


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.30.2...v2.30.3

## [v2.30.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.30.2) — 2026-12-26

## What's Changed
* Added an icon and a cover picture by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/186
* Restructured the repository by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/187


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.30.1...v2.30.2

## [v2.30.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.30.1) — 2026-12-26

## What's Changed
* pulled base images from mirror.gcr.io because ECR Public hit its data limit by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/182
* Pulled base images from mirror.gcr.io by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/183
* Ignored the local .caos folder by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/184


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.30.0...v2.30.1

## [v2.30.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.30.0) — 2026-12-26

gave every guest a private workspace and made the server hold more concurrent users (#180)

## [v2.29.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.29.0) — 2026-12-25

- Redesigned the login: a live network canvas with the sign-in panel cabled into it, randomised packet traffic with a pause button.
- On phones the whole login fits one screen, sign-in providers included.
- Fixed layouts across the app for phones, tablets, laptops, wide screens and TVs up to 8K.
- Added motion to panels, menus and page entrances, respecting reduced motion.

## [v2.28.4](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.28.4) — 2026-12-23

Search titles and descriptions reworded around online network planning, the signed-out heading describes the product, malformed or oversized request bodies now answer 400 or 413 instead of 500.

## [v2.28.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.28.3) — 2026-12-20

## What's Changed
* No text under 12px by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/168


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.28.2...v2.28.3

## [v2.28.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.28.2) — 2026-12-20

## What's Changed
* Set the OCI image labels on every image build by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/165
* Lighthouse: no 401 for anonymous visitors, source maps by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/166


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.28.1...v2.28.2

## [v2.28.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.28.1) — 2026-12-20

## What's Changed
* NetViz images move to the private GitHub registry by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/163


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.28.0...v2.28.1

## [v2.28.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.28.0) — 2026-12-20

## What's Changed
* Rebuilt the NetViz login page as a split screen by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/161


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.27.5...v2.28.0

## [v2.27.5](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.27.5) — 2026-12-20

## What's Changed
* Made the main landmark focusable for the skip link by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/159


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.27.4...v2.27.5

## [v2.27.4](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.27.4) — 2026-12-20

## What's Changed
* Added the shared VPS deploy lock to the deploy script by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/144
* Give every main element the id the skip link points at by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/156
* Consent banner link says what it opens by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/157


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.27.3...v2.27.4

## [v2.27.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.27.3) — 2026-12-19

The first HTML of each public page has one main landmark and one h1; the noscript fallback is a section.

## [v2.27.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.27.2) — 2026-12-19

Routers now enforce their ACL rules in the packet simulation (#141). The first HTML of each public page carries a feature list, a main landmark and the Organization logo, and an apple touch icon is served.

## [v2.27.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.27.1) — 2026-12-18

Added llms.txt describing NetViz for AI assistants.

## [v2.27.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.27.0) — 2026-12-18

The home page now states NetViz as a product and publisher in structured data, and the first HTML links every public page so crawlers can follow them.

## [v2.26.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.26.2) — 2026-12-16

The privacy, impressum and terms pages now carry their own title, description, canonical and heading in the first HTML response.

## [v2.26.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.26.1) — 2026-12-08

The link-preview image is now served as a real picture. It was an LFS pointer file, so shared links to the site previewed blank.

## [v2.26.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.26.0) — 2026-12-08

Copper CAT and fibre cable types on links, solo to quad band Wi-Fi devices with dedicated mesh backhaul from three bands.

## [v2.25.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.25.0) — 2026-12-08

Copper CAT and fibre cable types on links, solo to quad band Wi-Fi devices with dedicated mesh backhaul from three bands.

## [v2.24.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.24.1) — 2026-12-08

Retired the stale autosave so browsers show the new starting network.

## [v2.24.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.24.0) — 2026-12-08

Builder device list as a two-column tile grid, packet list virtualised and batched so long captures stay smooth and keep every packet, auto-scroll pauses when scrolling up.

## [v2.23.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.23.0) — 2026-12-07

The not-found page shows an animated plug figure.

## [v2.22.5](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.22.5) — 2026-12-07

Toolbars and toasts are solid instead of blurred glass.

## [v2.22.4](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.22.4) — 2026-12-07

Transitions name their properties, toggle knobs move by transform, admin table head in sentence case.

## [v2.22.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.22.3) — 2026-12-07

Three small controls are easier to hit: the sidebar sign-in button, the checklist close button and Open builder.

## [v2.22.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.22.2) — 2026-12-07

The broken link on the 404 screen is easier to read.

## [v2.22.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.22.1) — 2026-12-07

The 404 screen shows two nodes joined by a broken link.

## [v2.22.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.22.0) — 2026-12-07

A real 404 page: unknown URLs show a not-found screen and get a 404 status. security.txt and favicon.ico are served as real files.

## [v2.21.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.21.2) — 2026-12-07

Section captions in the builder, packets and admin pages are now sentence case instead of tracked-out capitals; table headers keep capitals.

## [v2.21.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.21.1) — 2026-12-07

Small labels in the network builder now use the 10 and 12px steps of the type scale instead of 9, 9.5 and 11.5px.

## [v2.21.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.21.0) — 2026-12-07

New default network, The neighbourhood: three homes (plain, mesh, home office), a company with edge router, firewall, DMZ and three subnets, two ISPs and a real power grid. Also: live interface panel, 3D framing of large networks, compact interface form.

## [v2.20.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.20.0) — 2026-12-07

Extra network cards and virtual cards request an address by DHCP and share the first address.

## [v2.19.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.19.0) — 2026-12-07

Walk through the 3D network view with the keyboard and the mouse.

## [v2.18.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.18.0) — 2026-12-07

The dashboard previews the network in 3D with the builder's scene, and its captions are sentence case.

## [v2.17.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.17.0) — 2026-12-06

Realistic difficulty with an auto-built power grid, a 3D view with clickable devices and flat packet cards, Wi-Fi generations, repeaters and mesh systems, five example networks as the start network, and fixes for dropped-device position, stored Wi-Fi links and edge settings lost before a trace.

## [v2.16.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.16.2) — 2026-12-05

Split the builder page, toolbar, inspector, properties panel and packet simulator into modules; kept long status messages inside the toolbar; no other behaviour change.

## [v2.16.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.16.1) — 2026-12-05

DHCP broadcasts stay inside their network segment unless a router relays them; routers can run their own DHCP scope; firewall rule form no longer clipped; wrapped builder palette descriptions.

## [v2.16.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.16.0) — 2026-12-05

Test mode: no sign-in, one fixed test user, refused in production.

## [v2.15.9](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.9) — 2026-12-05

Live packet graph scrolls steadily and runs a moment behind the clock, so it no longer wobbles.

## [v2.15.8](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.8) — 2026-12-03

Dependency updates.

## [v2.15.7](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.7) — 2026-12-03

cross-spawn 7.1.2 (critical advisory).

## [v2.15.6](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.6) — 2026-11-30

Login page main landmark and skip link landmark.

## [v2.15.5](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.5) — 2026-11-30

Operator address in the Impressum and privacy document.

## [v2.15.4](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.4) — 2026-11-30

Tour step selector with a full-size target.

## [v2.15.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.3) — 2026-11-30

Skip to content link as the first tab stop.

## [v2.15.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.2) — 2026-11-29

Container scan moved into its own workflow with a Trivy badge in the readme.

## [v2.15.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.1) — 2026-11-29

Accessibility fixes: names, labels and focus.

## [v2.15.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.15.0) — 2026-11-29

Getting started checklist and skeleton loaders on the overview.

## [v2.14.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.14.2) — 2026-11-27

The admin stat tiles are flat like the rest of the app, and the README has a current admin console screenshot.

## [v2.14.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.14.1) — 2026-11-27

The packet stream opens at once and keeps alive, and the overview starts a capture so the rate is live.

## [v2.14.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.14.0) — 2026-11-27

Add Interface gives the next free name, a MAC and an address on the next network instead of another blank eth0. The dashboard rate comes from the live packet stream and slides smoothly.

## [v2.13.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.13.2) — 2026-11-26

The overview greets by time of day and by first name (or marks the visit as anonymous), shows one line per visit, and is laid out around the saved network, the live capture rate and the tools. Fit-to-view stops at 1x so the sample network is no longer blown up on ultrawide screens. Fonts are served as files.

## [v2.13.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.13.0) — 2026-11-26

The overview greets by time of day and by first name (or marks the visit as anonymous), shows one line per visit, and is laid out around the saved network, the live capture rate and the tools. Fit-to-view stops at 1x so the sample network is no longer blown up on ultrawide screens.

## [v2.13.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.13.1) — 2026-11-26

Fonts are served as files instead of inlined data: URIs, which the font policy blocked.

## [v2.12.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.12.1) — 2026-11-26

Fit-to-view stops at 1.25x, so a small network is no longer drawn at three times size.

## [v2.12.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.12.0) — 2026-11-26

New look: warm graphite palette with one amber accent, flat device plates with a type stripe and status LED, neutral links, graph-paper canvas, a dashboard that draws the saved network and shows a live capture rate, and a packet table whose first two columns no longer overlap.

## [v2.11.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.11.0) — 2026-11-24

Ctrl+S saves the network and no longer opens the browser's dialog. Signed out, the network stays in this browser instead of the shared server workspace. The Save button shows slow saves, then Saved or Retry.

## [v2.10.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.10.0) — 2026-11-24

GET /api/info answers name, version, revision, build date and repository URL, and the running image knows its own build metadata.

## [v2.9.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.9.1) — 2026-11-24

The bottom bar matches the portfolio: Status with the pulsing green dot, Impressum, Privacy Policy and Contact, then Terms of Use.

## [v2.9.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.9.0) — 2026-11-23

The CIDR calculator is now a page search engines can read: its own title, description, text and FAQ are in the HTML before any script runs. Entf and Backspace delete the selected devices and links (undoable), and the guide mentions the keys. The bottom bar matches the other apps.

## [v2.8.5](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.8.5) — 2026-11-22

The page title now names the CIDR calculator.

## [v2.8.4](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.8.4) — 2026-11-22

Every route carries its own canonical address, and the login, admin and account pages say noindex.

## [v2.8.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.8.3) — 2026-11-21

The container image no longer ships the npm bundled in the Node base image, OS packages are upgraded at build time and a Trivy scan of the image runs on every change. Patched follow-redirects, body-parser and proxy-addr.

## [v2.8.3](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.8.3) — 2026-11-21

The container image no longer ships the npm bundled in the Node base image, OS packages are upgraded at build time and a Trivy scan of the image runs on every change. Patched follow-redirects, body-parser and proxy-addr.

## [v2.8.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.8.2) — 2026-11-21

Cache policy for the web app: hashed assets are kept for a year and index.html and other static files revalidate with their ETag, so a deploy shows at once and an unchanged file costs a 304.

## [v2.8.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.8.1) — 2026-11-13

Dashboard without stat tiles, icon chips and the feature list; IBM Plex Sans instead of Inter; no graph-paper background.

## [v2.8.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.8.0) — 2026-11-01

- Added an account page for data export and deletion, with version history in the export.
- Added robots.txt, a sitemap, a meta description and Open Graph tags so search engines can index the tools.
- API responses now carry HATEOAS links and several response correctness fixes.
- Dependency updates.

## [v2.7.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.7.2) — 2026-09-13

## What's Changed
* made the footer version pill truly centered regardless of content width by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/19


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.7.1...v2.7.2

## [v2.7.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.7.1) — 2026-09-12

## What's Changed
* fix(client): restyle footer bar and fix external-link rel attributes by @Wolfi-OwO in https://github.com/Wolfi-OwO/network-visualizer/pull/16


**Full Changelog**: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.7.0...v2.7.1

## [v2.7.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.7.0) — 2026-09-05

Minor release: proves the CI -> ACR (globalcr01) -> SSH -> VPS deploy chain end to end after the netviz-rg Azure decommission.

## [v2.6.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.6.0) — 2026-09-05

Fix the build blocked since 2026-08-24 by committing the missing `tooling/markdown.js` helper vite.config.ts depends on. Migrate deploys off Azure Container Apps to the Contabo VPS (SSH, docker-compose, systemd). Add `/livez`+`/readyz` alongside the existing `/api/live`+`/api/ready` health paths, and make Caddy the single owner of CSP/HSTS/Referrer-Policy/X-Frame-Options/X-Content-Type-Options instead of duplicating them in helmet.

## [v2.5.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.5.2) — 2026-08-23

Legal compliance: PRIVACY, IMPRESSUM and TERMS_OF_USE documents, footer links, GDPR endpoints, and cookie consent.

Publishing this release triggers the standard pipeline: version sync onto main, full test suite, image package, and the gated production rollout.

## [v2.5.1](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.5.1) — 2026-08-03

Accessibility and a few polish fixes found during a full audit of the client:

- Keyboard access to the device palette — dragging was the only way to add a device to the topology, with no keyboard path at all
- Real labels on the 37 properties-panel fields (screen readers ignored the placeholder-only labels that stood in for them)
- A visible focus ring on the packet filter input, which had `outline-none` and nothing replacing it
- Toasts now announce to screen readers
- Two color-contrast fixes below WCAG AA
- The live packet-capture list no longer renders all 5000 rows unvirtualized
- A dead CSS token removed, and the correct cursor affordance on icon-only buttons

## [v2.5.0](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.5.0) — 2026-07-14

## Production environment is now asserted, not inherited

Production has been running on the `netviz-pr-8` throwaway database with the password-less dev login enabled since 12 Jul. The v2.4.1 rollout built its revision by copying the one then serving production — which had itself been copied from a PR-8 preview — and inherited the preview's `MONGODB_DB_NAME` and `ALLOW_DEV_LOGIN` overrides. Every subsequent release would have carried them forward.

Deploys now pin production's identity explicitly: no database override (so the database named in the connection string is used) and no dev login. PR previews keep their own `netviz-pr-N` databases; those overrides now die with the preview.

**This release returns production to the productive database.**

## Scale to zero

A revision's scale is immutable once created, so the `--min-replicas 0` already in `deploy.yml` never reached the running revision — it was created with `min=1` and has held a replica continuously, at zero requests, ever since. This release creates the first revision that actually scales to zero.

## Revision naming

Revisions are suffixed with the workflow run number instead of the 11-digit run ID, which had pushed the version out of the portal's visible column (`netviz--v2-4-1-…`).

## [v2.4.2](https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v2.4.2) — 2026-07-13

## Changes

- ci: authenticate release-please with a PAT (#9)
- ci: delete a PR's preview images from ACR on teardown (#11)
- feat: cut releases by publishing a GitHub Release (#12)
- docs: update ReadMe, deploy runbook and tech-debt for the new release flow (#14)

First release cut with the new flow: publishing this Release is what ships it.

# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project adheres to [Semantic Versioning](https://semver.org/).

> **This file is generated.** Since v2.3.0, entries are written by
> [release-please](https://github.com/googleapis/release-please) from the
> Conventional Commit messages on `main` — do not add an `Unreleased` section or
> edit released entries by hand. To change what appears here, write a better commit
> message (or PR title, since merges are squashed). See
> [docs/releasing.md](docs/releasing.md).

## [2.4.1](https://github.com/Wolfi-OwO/network-visualizer/compare/v2.4.0...v2.4.1) (2026-07-12)

### CI/CD

- restore .github workflows and templates ([#7](https://github.com/Wolfi-OwO/network-visualizer/issues/7)) ([64051a4](https://github.com/Wolfi-OwO/network-visualizer/commit/64051a44f9335510217a5bb92bd83570f0f9368e))

## [2.4.0](https://github.com/Wolfi-OwO/network-visualizer/compare/v2.3.0...v2.4.0) (2026-07-12)

### Added

- automate releases with release-please and fix version drift ([#5](https://github.com/Wolfi-OwO/network-visualizer/issues/5)) ([b1291c9](https://github.com/Wolfi-OwO/network-visualizer/commit/b1291c929ab1681b4243bfe4dbfea5de0dd0d773))

## [2.3.0] - 2026-07-11

### Changed

- **Continuous delivery now runs on a single Container App.** `netviz` is in
  multiple-revision mode; production and every PR preview are revisions of that
  one app. No second app, no extra infrastructure to pay for or provision.
- **Production releases are health-gated.** `deploy.yml` copies a new revision
  from the revision currently serving production, waits for it to report healthy,
  and only then shifts 100% of the traffic to it — a revision that fails to boot
  never receives users. The revision it replaces is kept active, so a rollback is
  a single `az containerapp ingress traffic set`. `deploy.yml` still doubles as
  the rollback tool (dispatch it with an older tag).
- **Per-PR previews are zero-traffic revisions of the production app.** Each PR
  gets its own public revision URL and its **own throwaway database** — the
  preview reuses production's Mongo secret but overrides `MONGODB_DB_NAME`, so it
  lands on a separate database in the same cluster and cannot see or change
  production data. `pr-preview.yml` never touches the ingress traffic split, so a
  preview cannot take production traffic. Revisions are deactivated when the PR is
  merged or closed.
- Both workflows copy from _the revision serving 100% of traffic_, never from
  `latest` — otherwise a preview's env overrides would be inherited by the next
  production release and point production at a throwaway PR database.
- `deploy.yml` sets `MONGODB_CONNECTION_STRING` explicitly, fixing production
  drift left when the app was renamed off the old `MONGO_URI` variable.
- Release workflow permissions widened to `contents: write` + `id-token: write`
  so the gated production deploy can mint its OIDC token.

### Added

- `MONGODB_DB_NAME` — optional override for the database named in the connection
  string. Lets a deployment share a Mongo cluster (and its connection secret)
  while keeping its own data; this is what makes per-PR preview databases
  possible without a second cluster or a second secret.
- `pr-preview.yml` — opt-in per-PR preview (repo variable `PREVIEW_ENABLED`) that
  builds the PR image, copies it onto a zero-traffic revision of the production
  app, comments the live URL, and tears it down on close.
- `ci.yml` posts a **coverage-report comment** on every pull request (sticky,
  updated in place on each push).

### Fixed

- `dropCurrentDatabase()` now honours `MONGODB_DB_NAME`. Without this,
  `DB_RECREATE=true` on a preview would have dropped **production's** database,
  since the preview shares production's connection string.
- The Mongo connection string (credentials included) is no longer written to the
  application log on startup.

### Removed

- `pr-staging.yml`, the dedicated staging Container App, and the `netviz-preview`
  app with its `mongo:7` sidecar — all replaced by preview revisions on the
  production app. The `PREVIEW_CONTAINERAPP_NAME` repo variable is no longer used.

## [2.2.0] - 2026-07-05

### Added

- **Use-case documentation** under `docs/use-cases/`: use-case diagrams and
  descriptions (actors, flows, UML) plus a requirements catalog.
- **High-resolution UI screenshots** under `docs/screenshots/page/` (dashboard,
  network builder, packet capture, CIDR calculator, login).
- Opt-in **per-PR staging preview** (`pr-staging.yml`, repo variable
  `STAGING_ENABLED`); `package.yml` gained a `push_latest` input so preview
  builds don't move the `:latest` tag.
- `.markdownlint.json` defining the repo's Markdown ruleset.

### Changed

- **Frosted-glass UI refresh:** an ambient aurora backdrop, translucent panels,
  glowing accents and smooth entrance / hover / focus transitions across the
  layouts, toasts and every page (reduced-motion respected).
- **Staged delivery:** a published GitHub Release runs
  **test -> package -> deploy staging -> deploy production**, with production gated
  behind the environment's required-reviewers approval.

### Fixed

- Corrected README instructions: `docker-compose.yml` lives in `application/`,
  so Compose is run from there (not the repo root).
- Aligned Markdown tables and cleaned up documentation so the whole repo passes
  `markdownlint` under the new ruleset.

## [2.1.0] - 2026-07-04

### Added

- Composable, individually-runnable GitHub Actions workflows: `lint.yml`,
  `package.yml`, `deploy.yml` (with an `environment` input) and `release.yml`.
- `docker-compose.yml` bringing up MongoDB + the backend for local development.
- A reusable `select-menu` component and assorted UI building blocks.

### Changed

- **Renamed the project to _network-visualizer_** — repository URLs updated
  across configuration and docs.
- Development scripts switched to **`tsx`**, with `ts-node` ESM loader
  registration for the demo-data seeder.
- Standardized the `MONGODB_CONNECTION_STRING` environment variable across the
  backend, Compose and CI.
- Broad UI polish across the dashboard, packet-capture, network-builder, status,
  login and admin pages.

### Removed

- The monolithic `release-aca.yml` workflow (superseded by the split pipeline).
- The standalone `app.css`; styles consolidated into the Tailwind/`index.css`
  layer.

## [2.0.1] - 2026-07-02

### Changed

- **Multi-stage Dockerfile** with a container `HEALTHCHECK` and cleaner
  build/runtime environment configuration.
- Release workflow now pulls the image with the ACR admin credentials
  (documented ACR credential management).

### Fixed

- Network-builder interactions: silent (background) node-config updates,
  dynamic handle IDs so connections attach from any side, floating edge anchors
  for packet edges, a more realistic guided-build layout, and clearer tutorial
  steps.

## [2.0.0] - 2026-07-01

### Changed

- **Breaking:** authentication endpoints moved from `/api/auth/*` to `/auth/*`
  (sign-in is a browser redirect flow, not an API resource). Re-register your
  OAuth redirect URIs with each provider as
  `<public URL>/auth/{google|microsoft}/callback`.
- OAuth redirect URIs and post-login redirects are now derived from the incoming
  request instead of a statically configured base URL.

### Added

- Production documentation set: security policy (`SECURITY.md`), contributing
  guide (`CONTRIBUTING.md`), full API reference (`docs/api.md`), GitHub
  issue/PR templates, and this changelog.

## [1.2.1] - 2026-07-01

### Changed

- Reworked the footer version-display logic and refactored the client app
  configuration (build-time `VITE_APP_*` metadata wiring via `vite.config.ts`).

## [1.1.0] - 2026-07-01

### Added

- App version / build metadata shown in the footer, driven by environment
  configuration.

## [1.0.0] - 2026-07-01

Initial release of **NetViz — Network Visualizer & Simulator**: design,
visualize and _simulate_ enterprise networks in the browser.

### Added

- **Network Builder** — a drag-and-drop React Flow canvas with 25+ device types
  (routers, L2/L3 switches, firewalls, IDS/IPS, VPN gateways, load balancers,
  servers, endpoints, Internet/ISP…), configurable links, and per-device power
  that drives **DHCP (DORA)** addressing. Live concurrent packet simulation with
  a hop-by-hop **send-a-packet trace** enforcing longest-prefix routing, firewall
  ACLs, NAT, TTL, VLAN isolation and subnet segmentation. Undo/redo, autosave and
  a guided build tutorial.
- **Packet Capture (Wireshark-style)** — a live packet stream over Server-Sent
  Events with a protocol tree, hex dump and statistics, generating 16+ protocols
  with per-protocol on/off toggles.
- **CIDR Calculator** — subnet / network / broadcast / host math, binary view,
  subnet splitter and route summarization with strict input validation.
- **Design-validation engine** for network topologies (VLANs, security zones).
- **Accounts, roles & administration** — OAuth 2.0 sign-in (Google / Microsoft)
  with CSRF-protected state and a password-less dev login; signed-JWT session
  cookies; role-based access control (`admin`/`editor`/`viewer`) with per-user
  isolated workspaces; an admin console with an audit log and system metrics; and
  a public **status page** backed by a health-sampling service.
- **RESTful HTTP API** (Richardson Maturity Model level 3) with HATEOAS `_links`,
  a `GET /api` hypermedia entry point, and liveness/readiness probes.
- **Single-image deployment** — the Express backend serves the built SPA; a
  Docker image with OCI metadata, an initial CI workflow, ESLint, and a
  Mocha + Supertest + c8 test suite running against an in-memory MongoDB.

[2.3.0]: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.1.0...v2.2.0
[2.1.0]: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.0.1...v2.1.0
[2.0.1]: https://github.com/Wolfi-OwO/network-visualizer/compare/v2.0.0...v2.0.1
[2.0.0]: https://github.com/Wolfi-OwO/network-visualizer/compare/v1.2.1...v2.0.0
[1.2.1]: https://github.com/Wolfi-OwO/network-visualizer/compare/v1.1.0...v1.2.1
[1.1.0]: https://github.com/Wolfi-OwO/network-visualizer/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Wolfi-OwO/network-visualizer/releases/tag/v1.0.0
