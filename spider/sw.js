importScripts('../shared/classic-worker.js')

// Bump this revision when this app or any asset it caches changes.
startClassicWorker('spider', 'v4', [
  'position.js', '../shared/position-codec.js', '../shared/position-links.js', '../shared/card-art.js', '../shared/court-art.js',
])
