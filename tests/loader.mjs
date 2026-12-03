// SOLVANE test loader — maps the bare 'three' specifier the game uses onto the
// vendored build, so the game's own modules can be imported by plain node.
// One job: resolution only, no test logic lives here.
import { pathToFileURL } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') {
    return {
      url: new URL('../game/vendor/three.min.js', import.meta.url).href,
      shortCircuit: true,
    };
  }
  return nextResolve(specifier, context);
}
