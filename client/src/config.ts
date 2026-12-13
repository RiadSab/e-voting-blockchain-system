const env = import.meta.env;

// Defaults match infra/bootstrap.sh, so local development needs no .env file.
export const config = {
  serverUrl: env.VITE_SERVER_URL ?? "http://localhost:8083",
  relayerUrl: env.VITE_RELAYER_URL ?? "http://localhost:4002",
  merkleUrl: env.VITE_MERKLE_URL ?? "http://localhost:4000",
  rpcUrl: env.VITE_RPC_URL ?? "http://localhost:8545",
  ipfsGateway: env.VITE_IPFS_GATEWAY ?? "http://localhost:8080/ipfs",
  // The only factory whose elections the verification page trusts.
  factoryAddress: (env.VITE_FACTORY_ADDRESS ?? "0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9") as `0x${string}`,
  keycloak: {
    url: env.VITE_KEYCLOAK_URL ?? "http://localhost:8082",
    realm: env.VITE_KEYCLOAK_REALM ?? "e-vote-app",
    clientId: env.VITE_KEYCLOAK_CLIENT_ID ?? "evote-client",
  },
};
