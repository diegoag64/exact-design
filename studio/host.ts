// Host interfaces shared by the browser and the native workspace service.
export interface FileSystem {
  mkdir(path: string): Promise<void>;
  readdir(path: string): Promise<string[]>;
  readFile(path: string): Promise<Uint8Array>;
  atomicWriteFile(path: string, bytes: Uint8Array): Promise<void>;
  stat(path: string): Promise<{size?: number; modifiedMs?: number}>;
}
export type Storage = {fs: FileSystem};
export type Ctx2D = CanvasRenderingContext2D;
export type Frame = {width: number; height: number; cause: string; causes?: string[]};

// Ordered arguments from the source declarations in exact3/studio/app.contract.
export type SourceArgs = {
  camera: [key: string, x: number, y: number, zoom: number, next: string];
  document: [key: string, since: number];
  scene: [key: string, drawing: string, signature: string, since: number];
  edit: [key: string, op: string, id: string, value: string, x: number, y: number, timestamp: number];
  library: [key: string, op: string, name: string, value: string, preset: string, show: string, decision: string, timestamp: number];
  history: [key: string];
  savedDrafts: [key: string];
  connection: [key: string, url: string, revision: number];
  discover: [owner: string, existing: string[], revision: number];
  design: [op: string, session: string, url: string, version: number, row: string, value: string, timestamp: number];
  chatAct: [key: string, url: string, op: string, text: string, context: string, model: string, id: string];
  chatRecord: [key: string, url: string];
  expoSetup: [project: string, token: string];
  chat: [project: string];
  expo: [project: string, device: string, route: string, run: string, action: string];
  native: [screens: string, device: string, appearance: string, run: string, capture: string];
  previews: [requests: string];
  previewSignal: [session: string];
};
