/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_STPL_CLUSTER?: string;
  readonly VITE_STPL_RPC_URL?: string;
  readonly VITE_STPL_PROGRAM_ID?: string;
  readonly VITE_STPL_VAULT_ADMIN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
