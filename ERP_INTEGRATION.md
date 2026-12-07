# Fleet ⇄ ERP integration (Atelier Biskra)

Base URL: the Fleet server (e.g. `https://<fleet-host>`).

## Authentication
Send one of:
- header `x-api-key: <key>`
- header `Authorization: Bearer <key>`
- query `?token=<key>` (avoid; appears in logs)

Valid keys: the `ERP_INTEGRATION_TOKEN` environment variable, or any token stored in the `ApiKey` collection.

| Code | Meaning |
|---|---|
| 401 | key missing |
| 403 | key invalid / revoked |

## Endpoints

### `GET /api/integration/ping`
Connectivity/key check → `{ ok: true, service, time }`.

### `GET /api/integration/bons`
Closed bons (`status = termine`), oldest closure first.

| Query | Meaning |
|---|---|
| `since` | ISO 8601, only bons with `closedAt >= since` (400 if invalid) |
| `pending=1` | only bons not yet acknowledged as `synced` |
| `limit` | 1–1000 (default 1000) |
| `skip` | offset for paging |

Response: `{ total, count, skip, limit, bons: [ { ref, vehicle, panneType, description, status, openedAt, closedAt, statusHistory, lines[], erpSync } ] }`
Each line: `{ intervention, intervenant, intervenantType, isVidange, piece{ designation, family, ref, sn, qty, source, erpArticleId } }`. No costs.

### `GET /api/integration/bons/:ref`
Single bon by reference (`BR-2026-0001`), same shape. 404 if unknown.

### `GET /api/integration/vehicles`
Fleet master list: camions + remorques + véhicules légers. Optional `?kind=camion|remorque|vehicule`.
Item: `{ kind, externalId, plate, name, chassis, trailer, driver }`.

### `POST /api/integration/bons/:ref/ack`
ERP confirms it processed the bon. Idempotent; only for closed bons.

```json
{ "status": "synced", "erpBtRef": "BT-2026-0123" }
```
```json
{ "status": "failed", "error": "Article introuvable" }
```
`status` defaults to `synced`. Responses: `200 { success, ref, erpSync }`, `400` bad status, `404` unknown bon, `409` bon not closed.

`erpSync` = `{ status: pending|synced|failed, lastAt, erpBtRef, error }`.
Re-closing a reopened bon resets `erpSync.status` to `pending`.

## Suggested ERP polling loop
1. `GET /api/integration/bons?pending=1`
2. For each bon: create the bon de travail / deduct stock by `piece.ref`/`piece.sn`/`piece.qty`.
3. `POST .../ack` with `synced` (+ `erpBtRef`) or `failed` (+ `error`).

In Fleet, closed bons show an **ERP ✓ / ERP … / ERP ✗** marker under their status.
