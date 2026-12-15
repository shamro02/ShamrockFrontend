/** Sprite textures by id (cell.normal, hit.core, …) — only KenoScene looks inside. */
export type SceneTextures = Record<string, unknown>;
export function loadFonts(): Promise<void>;
export function loadTextures(): Promise<SceneTextures>;
export function holdTextures(): () => void;
