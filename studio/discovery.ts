import { screenRoute } from './project';

/** `state` names a preview state backed by fixture data; `path` is the route a person reads, without Studio's parameters. */
export type DiscoveredScreen = { name: string; route: string; dynamic: boolean; state: string; path: string };
export function hasRouteParameters(route: string): boolean {
  return route.split('/').some(part => part.startsWith(':') || part.includes('*'));
}
/** Plain routes whose path a preview state also opens. Setup and Add all leave them out: the states show that path
 *  with data, and the route stays in the list to add by hand. */
export function coveredRoutes(screens: DiscoveredScreen[]): Set<string> {
  const paths=new Set(screens.filter(s=>s.state).map(s=>s.path.split('?')[0]));
  return new Set(screens.filter(s=>!s.state&&paths.has(s.route)).map(s=>s.route));
}
export function parseRoutes(value: unknown): DiscoveredScreen[] {
  const entries = (value as {routes?: unknown})?.routes;
  if (!Array.isArray(entries) || entries.length > 1000) throw new Error('This server did not return an Exact route manifest.');
  const seen = new Set<string>();
  const screens: DiscoveredScreen[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') throw new Error('The route manifest contains an invalid screen.');
    if (entry.notfound === true) continue;
    if (typeof entry.name !== 'string' || !entry.name.trim() || typeof entry.pattern !== 'string' || !entry.pattern.startsWith('/')) throw new Error('The route manifest contains an invalid screen.');
    const route = screenRoute(entry.pattern);
    if (seen.has(route)) continue;
    seen.add(route);
    const words = entry.name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ').trim();
    const state=typeof entry.state==='string'?entry.state:'', path=state&&typeof entry.path==='string'?screenRoute(entry.path):route;
    screens.push({name: (state ? entry.name.trim() : words.charAt(0).toUpperCase() + words.slice(1)).slice(0,120), route, dynamic: hasRouteParameters(path), state, path});
  }
  return screens;
}
/** Whether a screen's route (a real path, with any query or fragment) is one the manifest pattern serves: `:name` takes
 *  one segment and `*name` the rest. */
export function routeServed(route: string, pattern: string): boolean {
  // Segments as the router compares them: a trailing slash is a segment of its own, so `/activity/` is not `/activity`.
  const parts = (route.split(/[?#]/)[0] || '/').split('/').slice(1), wanted = pattern.split('/').slice(1);
  for (let i = 0; i < wanted.length; i++) {
    if (wanted[i].startsWith('*')) return true;
    if (i >= parts.length) return false;
    if (wanted[i].startsWith(':') ? !parts[i] : wanted[i] !== parts[i]) return false;
  }
  return parts.length === wanted.length;
}

/** A named fixture disappears independently of the live path it uses. */
export function missingRoutes(existing:string[],routes:DiscoveredScreen[],statesAvailable=true){
  const fixtures=new Set(routes.filter(r=>r.state).map(r=>r.route));
  const live=routes.filter(r=>!r.state);
  return [...new Set(existing)].filter(route=>{
    if(!route)return false;
    // A failed read or unknown app folder cannot establish that a fixture was removed.
    if(new URLSearchParams(route.split('#')[0].split('?')[1]).has('__ed_state'))return statesAvailable&&!fixtures.has(route);
    return !live.some(r=>routeServed(route,r.route));
  });
}
