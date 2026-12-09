importScripts('../shared/classic-worker.js')

// Bump this revision when this app or any asset it caches changes.
startClassicWorker('mahjong', 'v5', ['position.js', 'tile-art.js', '../shared/position-codec.js', '../shared/position-links.js'])
