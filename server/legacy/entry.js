// The page for browsers too old to run app.js as written, such as a Samsung TV's Chrome 63. The
// Dockerfile bundles this into public/legacy.js with esbuild, lowering the syntax to Chrome 63, and
// index.html loads it instead of app.js where Array.prototype.at (Chrome 92, the newest thing the page
// uses) is missing. The polyfills come first, so they're in place before the page runs.
import './polyfills.js'
import '../public/app.js'
