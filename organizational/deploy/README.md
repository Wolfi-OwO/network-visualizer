# Deployment

NetViz is a single self-contained container (Express API that also serves the
built SPA). It deploys to **Azure Container Apps** — managed HTTPS ingress, a
free `*.azurecontainerapps.io` URL, and no server to patch. The database is a
managed MongoDB (Cosmos DB for MongoDB vCore, or MongoDB Atlas).

There is exactly **one Container App: `netviz`**, in **multiple-revision mode**.
Production and every PR preview are revisions of that same app — no second app,
no extra infrastructure. Production holds **100% of the traffic** on the app's
main URL; a preview is a **zero-traffic revision** reachable only at its own
revision URL. Only a release moves production traffic.

```mermaid
flowchart LR
    subgraph pr["Per pull request (pr-preview.yml)"]
        open["PR opened/updated"] --> ci["CI: lint/build/test -> coverage comment"]
        open --> prev["preview revision (0% traffic) -> URL comment"]
        close["PR merged/closed"] --> down["deactivate preview revision"]
    end
    subgraph delivery["Per release (release.yml)"]
        release["GitHub Release"] --> test["test (CI suite)"] --> package["package: build & push to ACR"] --> gate{"approve?"} --> prod["deploy -> new revision -> shift traffic to 100%"]
    end
    subgraph runtime["Runtime — one app, many revisions"]
        internet["Internet"] -- "netviz URL (100%)" --> prodrev["production revision"] --> mongo[("managed MongoDB · db: netviz")]
        internet -- "per-PR revision URL (0%)" --> prevrev["preview revision"]
        prevrev --> prevdb[("same cluster · db: netviz-pr-N")]
    end
```

## Guides

- **[data-and-storage.md](./data-and-storage.md)** — where the database lives, disk budget, weekly image trim, previews.
- **[azure-container-apps.md](./azure-container-apps.md)** — the full runbook:
  provision (ACR, database, Container App), no-domain setup (free ACA URL),
  custom domains, and continuous delivery.

## Per-PR previews (pr-preview.yml)

Every pull request gets an isolated preview **on the production app itself**, as
an extra revision:

1. **test -> coverage comment** — [`ci.yml`](../../.github/workflows/ci.yml) runs
   lint/build/tests and posts the server coverage as a sticky PR comment.
2. **preview -> URL comment** — [`pr-preview.yml`](../../.github/workflows/pr-preview.yml)
   builds the PR image and copies a new revision **from the production revision**,
   overriding only the image and a couple of env vars. It lands with a traffic
   weight of 0 and is reachable at its own FQDN
   `https://netviz--pr-<N>-<sha>.<region>.azurecontainerapps.io`, posted as a
   sticky comment.
3. **merge/close -> teardown** — closing the PR deactivates its preview
   revision(s), stopping the replica. Nothing to clean up by hand.

Three things keep a preview from harming production, even though they share an
app:

- **Traffic** — `pr-preview.yml` never calls `az containerapp ingress traffic
set`. A new revision in multiple-revision mode starts at weight 0, so a preview
  _cannot_ take production traffic; the workflow also asserts its own weight is 0
  and deactivates itself if it somehow isn't.
- **Data** — the preview inherits production's Mongo connection secret but
  overrides **`MONGODB_DB_NAME=netviz-pr-<N>`**, so it lands on its own database
  in the same cluster. It can't read or write production data, and it seeds its
  own demo topology on first load. (This is why `dropCurrentDatabase()` honours
  `MONGODB_DB_NAME` — otherwise `DB_RECREATE=true` on a preview would drop
  production's database.)
- **No leak-back** — both workflows copy from _the revision currently serving
  100% of traffic_, never from `latest`. Copying from `latest` would drag a
  preview's `MONGODB_DB_NAME` into the next production release and point
  production at a throwaway PR database.

Sign-in: a preview's URL is not a registered OAuth redirect URI, so previews set
`ALLOW_DEV_LOGIN=true` to stay reviewable. That's safe precisely because the
preview database is a throwaway.

It is inert until you set the repository variable **`PREVIEW_ENABLED=true`**, and
never runs for fork PRs (their token can't read secrets). Preview deploys use the
`staging` GitHub environment purely for its OIDC identity — they never require
approval and never touch production.

> **Cost note.** Preview revisions run at `minReplicas=0`, so an idle preview
> costs nothing and cold-starts on the first request. Nothing extra is
> provisioned: previews reuse the production app and its Mongo cluster.

## Releases -> production (release.yml)

A release is the **only** thing that moves production traffic — and a release only
happens when **you publish a GitHub Release**. Merging a PR into `main` ships
nothing, and pushing a bare tag does nothing.

[`release.yml`](../../.github/workflows/release.yml) runs on `release: published`.
It first sets every version file to the tag you published, lands that on `main` as
a commit **authored by you** (not a bot), and **re-points the tag at that commit** —
because the commit you tagged still carried the _previous_ version. Everything
below then builds from the moved tag:

1. **test** — reuses [`ci.yml`](../../.github/workflows/ci.yml) so nothing ships
   that hasn't passed lint/build/tests.
2. **package** — [`package.yml`](../../.github/workflows/package.yml) builds the
   client + Docker image and pushes it to ACR with the admin credentials.
3. **deploy -> production** — [`deploy.yml`](../../.github/workflows/deploy.yml)
   copies a new revision of `netviz` from the current production revision with
   that image, **waits for it to report healthy**, and only then shifts 100% of
   the traffic onto it. If the revision never becomes healthy the traffic is never
   moved and production keeps serving the old one. Give the `production`
   environment a **Required reviewers** rule so this job pauses for a maintainer's
   approval — the manual go-live gate.

> You choose the version number when you draft the Release; the pipeline writes it
> into every file that records it and moves the tag onto that commit — see
> [docs/releasing.md](../../docs/releasing.md) for the full process, including what
> happens when a release half-fails.

`deploy.yml` also runs standalone (`workflow_dispatch` with a `tag`), so it
doubles as the rollback tool: dispatch it with any older tag to cut production
back to it. The revision it replaced is kept active, so the fastest rollback of
all is a single command:

```bash
az containerapp ingress traffic set -g netviz-rg -n netviz \
  --revision-weight <previous-revision>=100 <bad-revision>=0
```

### One-time setup

- **Secrets** (repo-level): `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`,
  `AZURE_SUBSCRIPTION_ID`, `ACR_USERNAME`, `ACR_PASSWORD`.
- **Variables** (repo-level): `ACR_NAME`, `IMAGE_NAME`, `RESOURCE_GROUP`,
  `CONTAINERAPP_NAME` (`netviz` — the one and only app).
- **Environments**: `staging` (no gate — used only for preview OIDC) and
  `production` (**Required reviewers** = the go-live gate).
- **OIDC**: one federated credential per environment on the app registration,
  subjects `<prefix>:environment:staging` and `<prefix>:environment:production`
  (the service principal is Contributor on the resource group). Take `<prefix>`
  from `gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq
.sub_claim_prefix` — it is **not** always `repo:<owner>/<repo>`; GitHub may
  present `repo:<owner>@<ownerId>/<repo>@<repoId>`, and Entra matches the string
  exactly. A credential in the other form fails every login with
  `AADSTS700213`, which names Entra and so reads like a missing credential
  rather than a mismatched one. See
  [azure-container-apps.md](azure-container-apps.md).
- **Revision mode**: the app must be in multiple-revision mode. Both workflows
  enforce it, but you can set it by hand once:
  `az containerapp revision set-mode -g netviz-rg -n netviz --mode multiple`
  (traffic stays on the current revision).
- **Previews**: `gh variable set PREVIEW_ENABLED -R <owner>/<repo> --body true`.

See the runbook for the one-time provisioning of the registry, database and
Container App.

## Related

- Image / app metadata (OCI labels, footer version) — see
  [`application/Dockerfile`](../../application/Dockerfile) and
  [`application/client/.env.example`](../../application/client/.env.example).
- Roles & administration — see [`organizational/`](../README.md).
