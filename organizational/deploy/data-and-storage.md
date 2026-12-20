# NetViz: data and storage

## Data

- **Database:** MongoDB Atlas (`cluster0`), not on the VPS. Its size and limits are managed in the Atlas console, so moving it onto the VPS would add disk and backup work for no gain at this size.
- **Previews:** pull-request previews use the `previews-mongo` container (about 500 MB), one database per preview, removed when the pull request closes.
- **Starting network:** every new workspace, signed in or not, begins with the "neighbourhood" example (a company, three homes, two providers and the power line). It is built from code (`src/db/example-start.ts`) and copied into the owner's default network on first load.
- **Browser autosave:** unsaved edits are kept in `localStorage` under `netviz.topology.autosave.v2`. The version suffix is bumped whenever the starting network changes, so an old autosave cannot override it.

## Where it runs

All production stacks run on one Contabo VPS (Ubuntu 24.04, 96 GB disk). Images are built in CI and pushed to the private GitHub Container Registry (`ghcr.io/wolfi-owo`); the VPS pulls them from there, so the registry, not the VPS, is the long-term home of every image.

A weekly systemd timer (`docker-image-trim.timer`, Sundays 03:30) keeps the three newest images per application for blue-green rollback and deletes the rest. A running container pins its own image, so nothing in use is removed. Before the timer existed, old tags had grown to 51 GB; trimming them took disk use from 62 GB to 28 GB.

## Why the images stay on the VM's disk

Docker needs a real filesystem for its layers. The Contabo object storage is S3-style: it has no POSIX semantics or fsync, so mounting it under `/var/lib/docker` would make pulls and container starts slow and fragile. The registry copy in GHCR is already the off-VM store; the local copies only need to cover the last few releases.

## Disk budget

| What | Size |
| --- | --- |
| Databases (all stacks together) | about 1.5 GB |
| Docker images after the trim | about 10 GB |
| Free on the 96 GB disk | about 69 GB |

At these sizes a separate database host is not needed. Revisit it when the free space falls below 20 GB, and then move the database volume to block storage or a larger VPS rather than to object storage.

## Previews

Only NetViz and the portfolio have pull-request previews. Their teardown workflows run when the pull request closes, whether merged or not. Burrow, Nutrilens and Metrion have no preview environments, so no test copy of them is online.
