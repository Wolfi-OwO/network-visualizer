# NetViz: production deployment

NetViz runs as one container (Express API plus the built SPA) on the Contabo VPS behind Caddy. The database is MongoDB Atlas. It used to run on Azure Container Apps; that setup is retired and its runbook was removed.

## How a release reaches production

1. Publishing a GitHub Release is the release (see [docs/releasing.md](../../docs/releasing.md)). `release.yml` syncs the version files, runs the tests and calls `package.yml`.
2. `package.yml` builds the image and pushes it to the private GitHub Container Registry as `ghcr.io/wolfi-owo/network-visualizer`, with OCI labels for version, source, licence and revision.
3. `deploy.yml` rolls out to staging, then to production. Both wait for an approval on the GitHub environment.
4. The roll-out job opens SSH with a key that is restricted to a forced command: it can only run the app's `deploy.sh` on the VPS, which pulls the tagged image, starts the idle blue/green slot, waits for `/readyz` three times in a row and then switches Caddy. If the new slot never becomes ready, the old one keeps serving.

## Secrets and variables

Environment secrets: `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`. Repository secret for the version-sync job: `RELEASE_PLEASE_TOKEN`. The image push uses the workflow's own `GITHUB_TOKEN`; no registry password is stored.

## Previews

`pr-preview.yml` starts a throwaway container per pull request on the VPS (own non-production database, `noindex`), and `pr-preview-teardown.yml` removes it when the pull request closes.

## More

- [data-and-storage.md](./data-and-storage.md): databases, disk budget, image trimming.
- Live checks: `/livez` (process), `/readyz` (dependencies), status page `status.woofi-developments.at`.
