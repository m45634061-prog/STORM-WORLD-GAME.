# Cloudflare R2 setup for STORM WORLD

This repository is prepared for R2, but the game deliberately continues loading from `./models/` until a real public R2 custom-domain URL is configured and tested.

## 1. Create the bucket

1. In the Cloudflare dashboard, open **R2 Object Storage**.
2. Create a bucket named `storm-world-assets` (or choose another name and use that exact name for the GitHub secret below).
3. Keep the bucket private at the S3 API level. Do not publish S3 credentials in the game or repository.
4. Connect a domain you control to this bucket using the bucket's **Custom Domains** setting. Use the resulting HTTPS origin as the public asset origin. Do not use the development `r2.dev` URL for production.

The expected object keys are `models/<filename>.glb` and `models/manifest.json`.

## 2. Configure CORS on the bucket

Add this CORS policy (replace/add origins if you use another preview domain):

```json
[
  {
    "AllowedOrigins": [
      "https://m45634061-prog.github.io",
      "http://localhost:8000"
    ],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Range", "If-None-Match", "Content-Type"],
    "ExposeHeaders": ["ETag", "Content-Length", "Content-Type", "Cache-Control"],
    "MaxAgeSeconds": 3600
  }
]
```

CORS allows the browser to fetch GLB files from the separate asset origin. It does not make the S3 management API public.

## 3. Create R2 S3 credentials

Create an R2 API token with **Object Read & Write** permission scoped only to this bucket. Copy the Access Key ID and Secret Access Key once. Never put either value in `world.html`, the manifest, a commit, or a chat message.

## 4. Add GitHub Actions secrets

In the repository settings, open **Secrets and variables → Actions → New repository secret** and add:

- `CLOUDFLARE_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET` (for example, `storm-world-assets`)

The workflow `.github/workflows/sync-r2-assets.yml` uploads GLB files and the manifest when files under `models/` are pushed to `main`. It can also be started manually after secrets are configured.

## 5. Enable the R2 origin in the game

After the custom domain is active and a test GLB can be fetched successfully from the browser, set `WORLD_ASSET_BASE_URL` in `world.html` to the HTTPS origin only, without a trailing slash and without `/models`.

Example format: `https://assets.your-domain.example`

The loader appends `/models/<filename>.glb` automatically. Until that value is set, the existing `./models/<filename>.glb` path remains active.

## 6. Verify before switching

1. Upload one small GLB and the manifest.
2. Open its HTTPS URL directly and confirm it returns the GLB, not an HTML error page.
3. From the GitHub Pages game origin, confirm the browser can fetch it without a CORS error.
4. Only then set `WORLD_ASSET_BASE_URL` and test the world before migrating the remaining assets.

## Inventory

`models/manifest.json` is the current inventory of 50 distinct GLB filenames referenced by `world.html`. It is an inventory of references, not proof that all 50 binary files currently exist in the repository. The sync workflow uploads only files that are actually present in `models/`.
