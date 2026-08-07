/**
 * Lyra Brain API Server
 * Implements the contract for Lyra Mind Stream frontend
 * 
 * Required endpoints:
 * - GET /api/brain/health
 * - GET /api/brain/graph
 * - GET /api/brain/activity
 * - WebSocket /ws
 */

import { createServer } from 'http';
import { Server } from 'socket.io';
import express from 'express';
import cors from 'cors';

const app = express();
const httpServer = createServer(app);

// Allowed origins for CORS
// Extra origins can be added at deploy time without a code change:
//   EXTRA_ALLOWED_ORIGINS="https://lyra.example.com,https://my-tunnel.trycloudflare.com"
const EXTRA_ALLOWED_ORIGINS = (process.env.EXTRA_ALLOWED_ORIGINS || '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

const ALLOWED_ORIGINS = [
  'https://lyra-mind-stream.lovable.app',
  'https://brain.lyradash.site',
  'https://id-preview--2b425631-301b-479c-9351-6a6eceab8b79.lovable.app',
  'https://2b425631-301b-479c-9351-6a6eceab8b79.lovableproject.com',
  'http://localhost:3000',
  'http://localhost:5173',
  ...EXTRA_ALLOWED_ORIGINS,
];

// Domain suffixes that are always allowed (Lovable previews + Cloudflare tunnels).
// Mobile access goes through a cloudflared URL, so tunnel origins must pass CORS
// or every request from the phone fails and the UI reports the link as severed.
const ALLOWED_ORIGIN_SUFFIXES = [
  '.lovable.app',
  '.lovableproject.com',
  '.trycloudflare.com',
  '.cfargotunnel.com',
];

// Shared origin check used by both the REST CORS middleware and socket.io
const isOriginAllowed = (origin) => {
  // Allow requests with no origin (curl, mobile apps, native webviews, etc.)
  if (!origin) return true;
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  return ALLOWED_ORIGIN_SUFFIXES.some(suffix => origin.endsWith(suffix));
};

const originCallback = (origin, callback) => {
  if (isOriginAllowed(origin)) return callback(null, true);
  console.warn(`CORS rejected origin: ${origin}`);
  callback(new Error('Not allowed by CORS'));
};

// CORS middleware
const corsMiddleware = cors({
  origin: originCallback,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'Sec-WebSocket-Protocol'],
  credentials: true,
  maxAge: 86400
});

app.use(corsMiddleware);
app.use(express.json());

// Handle OPTIONS preflight - Express 5 compatible
app.use((req, res, next) => {
  if (req.method === 'OPTIONS') {
    res.status(204).send();
  } else {
    next();
  }
});

// Auth middleware
const authMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
  
  // For now, allow anonymous read-only access
  // In production, you'd validate the token here
  req.user = token ? { token } : null;
  next();
};

// Neural network configuration
const LAYERS = [
  { name: 'input', count: 128, color: '#00d4ff' },
  { name: 'concept', count: 256, color: '#a855f7' },
  { name: 'processing', count: 512, color: '#f97316' },
  { name: 'output', count: 128, color: '#22c55e' },
  { name: 'memory', count: 64, color: '#eab308' }
];

// Initialize neurons
const neurons = [];
let idCounter = 0;

LAYERS.forEach((layer, layerIndex) => {
  for (let i = 0; i < layer.count; i++) {
    neurons.push({
      id: `node-${idCounter++}`,
      layer: layer.name,
      layerIndex,
      color: layer.color,
      x: (layerIndex / (LAYERS.length - 1)) * 10 - 5,
      y: (Math.random() - 0.5) * 8,
      z: (Math.random() - 0.5) * 4,
      activation: Math.random() * 0.3,
      lastFired: Date.now(),
      connections: []
    });
  }
});

// Create edges (connections)
const edges = [];
let edgeIdCounter = 0;

for (let i = 0; i < neurons.length; i++) {
  const neuron = neurons[i];
  const nextLayer = LAYERS[neuron.layerIndex + 1];
  
  if (nextLayer) {
    const nextLayerNeurons = neurons.filter(n => n.layerIndex === neuron.layerIndex + 1);
    const numConnections = Math.floor(Math.random() * 5) + 2;
    
    for (let j = 0; j < numConnections; j++) {
      const target = nextLayerNeurons[Math.floor(Math.random() * nextLayerNeurons.length)];
      const edge = {
        id: `edge-${edgeIdCounter++}`,
        source: neuron.id,
        target: target.id,
        weight: Math.random() * 2 - 1,
        strength: Math.random()
      };
      edges.push(edge);
      neuron.connections.push(edge);
    }
  }
}

// Activity events log
const activityEvents = [];
const addActivityEvent = (type, data) => {
  const event = {
    id: `evt-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    type,
    timestamp: Date.now(),
    ...data
  };
  activityEvents.push(event);
  if (activityEvents.length > 1000) {
    activityEvents.shift();
  }
  return event;
};

// Simulate neural activity
function simulateNeuralActivity() {
  const now = Date.now();
  const activeNeurons = [];
  
  neurons.forEach(neuron => {
    const baseProbability = neuron.layer === 'input' ? 0.3 : 
                           neuron.layer === 'memory' ? 0.1 : 0.05;
    
    if (Math.random() < baseProbability && now - neuron.lastFired > 50) {
      neuron.activation = Math.random() * 0.5 + 0.5;
      neuron.lastFired = now;
      
      activeNeurons.push({
        id: neuron.id,
        layer: neuron.layer,
        activation: neuron.activation,
        timestamp: now
      });
      
      // Propagate to connected neurons
      neuron.connections.forEach(conn => {
        if (Math.random() < conn.strength * 0.5) {
          const target = neurons.find(n => n.id === conn.target);
          if (target) {
            setTimeout(() => {
              target.activation = Math.min(1, neuron.activation * conn.weight * 0.8);
              target.lastFired = Date.now();
            }, 20 + Math.random() * 30);
          }
        }
      });
    }
    
    neuron.activation *= 0.95;
  });
  
  return activeNeurons;
}

// Metrics
let metrics = {
  totalNeurons: neurons.length,
  activeCount: 0,
  firingRate: 0,
  avgActivation: 0,
  layerActivations: {}
};

// Health endpoint
app.get('/api/brain/health', (req, res) => {
  res.json({
    status: 'ok',
    version: '1.0.0',
    uptimeMs: Date.now() - startTime
  });
});

// Graph endpoint
app.get('/api/brain/graph', authMiddleware, (req, res) => {
  addActivityEvent('graph_accessed', { user: req.user?.token ? 'authenticated' : 'anonymous' });
  
  res.json({
    nodes: neurons.map(n => ({
      id: n.id,
      layer: n.layer,
      color: n.color,
      x: n.x,
      y: n.y,
      z: n.z,
      activation: n.activation
    })),
    edges: edges.map(e => ({
      id: e.id,
      source: e.source,
      target: e.target,
      weight: e.weight,
      strength: e.strength
    }))
  });
});

// Activity endpoint
app.get('/api/brain/activity', authMiddleware, (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  res.json({
    events: activityEvents.slice(-limit)
  });
});

// Root health check
app.get('/', (req, res) => {
  res.json({ status: 'Lyra Brain API', version: '1.0.0' });
});

// Socket.io setup
const io = new Server(httpServer, {
  path: '/ws',
  cors: {
    origin: originCallback,
    methods: ['GET', 'POST'],
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', 'Sec-WebSocket-Protocol']
  },
  transports: ['websocket', 'polling'],
  allowEIO3: true,
  pingTimeout: 60000,
  pingInterval: 25000
});

// WebSocket auth middleware
io.use((socket, next) => {
  const token = socket.handshake.query.token || 
                socket.handshake.auth?.token;
  
  // Check Sec-WebSocket-Protocol header
  const protocols = socket.handshake.headers['sec-websocket-protocol'];
  if (protocols) {
    const protocolList = protocols.split(',').map(p => p.trim());
    if (protocolList.includes('bearer')) {
      const bearerIndex = protocolList.indexOf('bearer');
      if (protocolList[bearerIndex + 1]) {
        socket.authToken = protocolList[bearerIndex + 1];
      }
    }
  }
  
  socket.authToken = socket.authToken || token;
  next();
});

io.on('connection', (socket) => {
  console.log('Client connected:', socket.id);
  addActivityEvent('client_connected', { socketId: socket.id });
  
  // Send initial neuron structure
  socket.emit('neural-structure', {
    neurons: neurons.map(n => ({
      id: n.id,
      layer: n.layer,
      color: n.color,
      position: { x: n.x, y: n.y, z: n.z },
      connections: n.connections.length
    })),
    layers: LAYERS
  });
  
  // Handle cognitive activity from clients
  socket.on('cognitive-activity', (activity) => {
    addActivityEvent('cognitive_activity', activity);
    
    const layerNeurons = neurons.filter(n => n.layer === activity.layer);
    if (layerNeurons.length > 0) {
      const numToActivate = Math.max(1, Math.floor(activity.intensity * 20));
      for (let i = 0; i < numToActivate; i++) {
        const neuron = layerNeurons[Math.floor(Math.random() * layerNeurons.length)];
        neuron.activation = Math.min(1, activity.intensity);
        neuron.lastFired = Date.now();
      }
      
      io.emit('cognitive-event', {
        type: activity.type,
        layer: activity.layer,
        intensity: activity.intensity,
        description: activity.description,
        timestamp: activity.timestamp,
        neuronCount: numToActivate
      });
    }
  });
  
  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id);
    addActivityEvent('client_disconnected', { socketId: socket.id });
  });
});

// Broadcast neural activity at 30fps
let lastBroadcast = Date.now();
setInterval(() => {
  const activeNeurons = simulateNeuralActivity();
  
  const now = Date.now();
  metrics.activeCount = neurons.filter(n => n.activation > 0.1).length;
  metrics.firingRate = activeNeurons.length / ((now - lastBroadcast) / 1000);
  metrics.avgActivation = neurons.reduce((sum, n) => sum + n.activation, 0) / neurons.length;
  
  LAYERS.forEach(layer => {
    const layerNeurons = neurons.filter(n => n.layer === layer.name);
    metrics.layerActivations[layer.name] = layerNeurons.reduce((sum, n) => sum + n.activation, 0) / layerNeurons.length;
  });
  
  // Send ping every 25s
  const timeSinceLastPing = now - lastBroadcast;
  if (timeSinceLastPing > 25000) {
    io.emit('ping', { timestamp: now });
  }
  
  io.emit('neural-activity', {
    activations: activeNeurons,
    metrics: metrics,
    timestamp: now
  });
  
  lastBroadcast = now;
}, 33); // ~30fps

const PORT = process.env.PORT || 3001;
const startTime = Date.now();

httpServer.listen(PORT, () => {
  console.log(`🧠 Lyra Brain API Server running on port ${PORT}`);
  console.log(`   REST API: http://localhost:${PORT}/api/brain/health`);
  console.log(`   WebSocket: ws://localhost:${PORT}/ws`);
  console.log(`   Total neurons: ${neurons.length}`);
  console.log(`   Total edges: ${edges.length}`);
});
