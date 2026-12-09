importScripts('../shared/classic-worker.js')

// Bump this revision when this app or any asset it caches changes.
startClassicWorker('spider', 'v3', ['../shared/card-art.js', '../shared/court-art.js'])
