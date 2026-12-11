# Client

React app for voters, admins and results.

```sh
npm install
npm run dev
```

It needs the local stack (`infra/bootstrap.sh`) and the server. The first run downloads the Semaphore proving files into `public/zk` and checks their hashes.

## How it is organised

| Folder | Content |
|---|---|
| `src/pages` | One file per page |
| `src/api` | One module per service. `server.ts` is the only one that uses a login |
| `src/auth` | Keycloak sign-in |
| `src/crypto` | Passphrase, ballot encryption and proof, run in a worker |
| `src/vendor/evote-crypto` | Compiled from `crypto/` with `npm run crypto`, which needs `wasm-pack` |
| `src/styles` | Tokens from `DESIGN.md`, then the app styles |

## Privacy rules

- Registration sends only the identity commitment.
- The vote page loads no sign-in code, sends no credentials and downloads the whole voter list. ESLint blocks the forbidden imports.
- The passphrase, the choice and the encryption randomness stay in a worker that is destroyed after use.

## Settings

Defaults match the local stack. For another setup, set `VITE_SERVER_URL`, `VITE_RELAYER_URL`, `VITE_MERKLE_URL`, `VITE_RPC_URL`, `VITE_IPFS_GATEWAY`, `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM` and `VITE_KEYCLOAK_CLIENT_ID`.
