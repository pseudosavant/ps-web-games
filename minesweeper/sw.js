importScripts('../shared/classic-worker.js')

// Bump this revision when this app or any asset it caches changes.
startClassicWorker('minesweeper', 'v4', ['position.js', '../shared/position-codec.js', '../shared/position-links.js'])
