/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MINI_GAME_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
