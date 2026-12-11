importScripts('../shared/classic-worker.js')

// Bump this revision when this app or any asset it caches changes.
startClassicWorker('hearts', 'v8', [
  '../shared/card-art.js', '../shared/court-art.js', '../shared/deck.js',
  '../shared/position-codec.js', '../shared/position-links.js', 'position.js',
  'online.html', 'online.css', 'online.js', 'online-view.js', 'online-host.js', 'online-match.js',
  'online-chat.js', 'online-chat-protocol.js', 'online-room-code.js',
  'online-peer.js', 'vendor/peerjs-1.5.5.min.js',
])
