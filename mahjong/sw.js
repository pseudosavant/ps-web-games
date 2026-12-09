importScripts('../shared/classic-worker.js')

// Bump this revision when this app or any asset it caches changes.
startClassicWorker('mahjong', 'v2', ['tile-art.js'])
