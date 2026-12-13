import type { Answer, Ctx2D, Frame } from './app.contract.d.ts';
import { render } from './render';
import { createStudioService } from './studio-service';

export const DISCOVERY_API = 'http://127.0.0.1:5175';
export const grants = `fs.read app:/data/projects.json\nfs.write app:/data/projects.json\nfs.read app:/data/projects\nfs.write app:/data/projects\nfs.read app:/data/design.json\nfs.read app:/data/design-drafts.json\nfs.read app:/data/design-history.json\nnet.fetch ${DISCOVERY_API}`;

const operations = createStudioService(DISCOVERY_API, () => fetch);
export const answer: Answer = (source, args, _store, storage) => operations[source](args, storage);
export const surfaces = { design: 10 };
export function draw(_surface: string, args: unknown[], ctx: Ctx2D, frame: Frame): boolean { render(args, ctx, frame); return false; }
