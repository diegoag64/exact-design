import {builds as exact3Builds} from './exact3-inspection';
import type {SourceChange} from './change-set';

/** A build of the app that its dev server keeps, and keeps serving, until it is released. */
export type HeldBuild={id:string;release():void};

export async function holdBuild(url:string,app:string):Promise<HeldBuild|null>{
  const local=exact3Builds.get(url);if(local?.dir===app)return local.hold();
  return null;
}

export async function buildWith(url:string,app:string,changes:SourceChange[]):Promise<HeldBuild>{
  const build=exact3Builds.get(url);
  if(!build || build.dir!==app)throw new Error('This project is not registered with Studio.');
  return build.hold(changes);
}
