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
