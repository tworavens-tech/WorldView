const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, downloadMediaMessage } = require('@whiskeysockets/baileys');
const QRCode = require('qrcode');
const qrcodeTerminal = require('qrcode-terminal');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
app.use(express.json({ limit: '50mb' }));

let sock = null;
let qrCode = null;
let state = 'disconnected';
let chats = [];
let chatStore = {};  // id -> { id, name, ... }

async function startWhatsApp() {
  const { state: authState, saveCreds } = await useMultiFileAuthState('./auth_info');
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    printQRInTerminal: true,
    auth: authState,
    browser: ['WorldView', 'Desktop', '1.0'],
  });

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;
    if (qr) {
      qrCode = qr;
      state = 'qr_ready';
      console.log('[WA] Scan QR code with WhatsApp');
      qrcodeTerminal.generate(qr, { small: true });
      const qrPath = path.join(__dirname, 'qr.png');
      QRCode.toFile(qrPath, qr, { width: 512 }).then(() => {
        console.log(`[WA] QR saved to ${qrPath}`);
      }).catch(err => {
        console.error('[WA] QR save failed:', err.message);
      });
    }
    if (connection === 'close') {
      const shouldReconnect = lastDisconnect?.error?.output?.statusCode !== DisconnectReason.loggedOut;
      state = shouldReconnect ? 'reconnecting' : 'logged_out';
      console.log('[WA] Connection closed:', lastDisconnect?.error?.message, '| reconnect:', shouldReconnect);
      if (shouldReconnect) startWhatsApp();
    } else if (connection === 'open') {
      state = 'connected';
      qrCode = null;
      console.log('[WA] Connected!');
    }
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('messages.upsert', async (m) => {
    for (const msg of m.messages) {
      if (!msg.key.fromMe && msg.message) {
        const from = msg.key.remoteJid;
        const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
        console.log(`[WA] Msg from ${from}: ${text.slice(0, 80)}`);
        
        // Auto-archive ALL text messages
        if (text) {
          const ts = new Date().toISOString();
          console.log(`[WA] ARCHIVE_TEXT ${from} ${ts}`);
          const archiver = spawn('./venv/bin/python', ['auto_archive.py', text, from, ts], {
            cwd: __dirname,
            detached: true,
            stdio: 'ignore'
          });
          archiver.unref();
        }
        
        // Also send smart reply to text messages
        if (text) {
          // Write text to temp file for auto_reply.py to process
          const textFile = `./text_${Date.now()}.txt`;
          fs.writeFileSync(textFile, text);
          console.log(`[WA] TEXT_REPLY ${from} ${textFile}`);
          const replyLog = `/tmp/auto_reply_text_${Date.now()}.log`;
          const replyPy = spawn('./venv/bin/python', ['auto_reply.py', '--text-file', textFile, from], {
            cwd: __dirname,
            detached: true,
            stdio: ['ignore', fs.openSync(replyLog, 'w'), fs.openSync(replyLog, 'a')]
          });
          replyPy.unref();
        }
        
        // If voice message, download it
        if (msg.message.audioMessage) {
          try {
            const buffer = await downloadMediaMessage(msg, 'buffer', {});
            const fn = `./voice_${Date.now()}.ogg`;
            fs.writeFileSync(fn, buffer);
            console.log(`[WA] Voice saved: ${fn}`);
            // Auto-reply pipeline: transcribe → generate reply → TTS → send
            console.log(`[WA] VOICE_RECEIVED ${from} ${fn}`);
            console.log('[WA] Starting auto-reply pipeline...');
            const logFile = `/tmp/auto_reply_${Date.now()}.log`;
            const python = spawn('./venv/bin/python', ['auto_reply.py', fn, from], {
              cwd: __dirname,
              detached: true,
              stdio: ['ignore', fs.openSync(logFile, 'w'), fs.openSync(logFile, 'a')]
            });
            python.unref();
            console.log(`[WA] Auto-reply log: ${logFile}`);
          } catch(e) { console.log('[WA] Voice download failed:', e.message); }
        }
      }
    }
  });

  sock.ev.on('chats.update', (c) => { chats = c; });

  // In-memory store: merge contact names / chat names
  sock.ev.on('messaging-history.set', ({ chats: newChats, contacts }) => {
    for (const c of newChats) { chatStore[c.id] = { ...chatStore[c.id], ...c }; }
    for (const ct of contacts || []) {
      if (ct.id) chatStore[ct.id] = { ...chatStore[ct.id], ...ct };
    }
    console.log(`[WA] Store loaded: ${Object.keys(chatStore).length} contacts/chats`);
  });
  sock.ev.on('chats.upsert', (c) => {
    for (const x of c) chatStore[x.id] = { ...chatStore[x.id], ...x };
  });
  sock.ev.on('contacts.upsert', (c) => {
    for (const x of c) chatStore[x.id] = { ...chatStore[x.id], ...x };
  });
  sock.ev.on('contacts.update', (c) => {
    for (const x of c) chatStore[x.id] = { ...chatStore[x.id], ...x };
  });
}

// API: status
app.get('/status', (req, res) => res.json({ state, connected: state === 'connected', qr: qrCode }));

// API: send text message
app.post('/send', async (req, res) => {
  const { number, text } = req.body;
  if (!number || !text) return res.status(400).json({ error: 'number and text required' });
  if (!sock || state !== 'connected') return res.status(503).json({ error: 'WhatsApp not connected' });
  try {
    const jid = number.includes('@') ? number : `${number.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
    const result = await sock.sendMessage(jid, { text });
    res.json({ success: true, id: result.key.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API: send voice note (file upload)
app.post('/send-voice', async (req, res) => {
  const { number, base64 } = req.body;
  if (!number || !base64) return res.status(400).json({ error: 'number and base64 required' });
  if (!sock || state !== 'connected') return res.status(503).json({ error: 'WhatsApp not connected' });
  try {
    const jid = number.includes('@') ? number : `${number.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
    const buffer = Buffer.from(base64, 'base64');
    const result = await sock.sendMessage(jid, { audio: buffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
    res.json({ success: true, id: result.key.id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// API: search contacts by name
app.get('/search', (req, res) => {
  const q = (req.query.q || '').toLowerCase();
  if (!q) return res.status(400).json({ error: 'q param required' });
  const results = Object.values(chatStore)
    .filter(c => (c.name || c.notify || '').toLowerCase().includes(q))
    .map(c => ({ id: c.id, name: c.name || c.notify || 'Unnamed' }))
    .slice(0, 20);
  res.json({ results });
});

// API: get recent chats
app.get('/chats', (req, res) => {
  res.json({ chats: chats.slice(0, 50).map(c => ({ id: c.id, name: c.name, unread: c.unreadCount })) });
});

// API: list all contacts (debug)
app.get('/contacts', (req, res) => {
  const all = Object.values(chatStore)
    .map(c => ({ id: c.id, name: c.name || c.notify || c.verifiedName || 'Unnamed' }))
    .filter(c => c.id.includes('@s.whatsapp.net'))
    .sort((a, b) => a.name.localeCompare(b.name));
  res.json({ count: all.length, contacts: all.slice(0, 50) });
});

// API: send text reply as voice (TTS auto-generate)
app.post('/reply', async (req, res) => {
  const { number, text } = req.body;
  if (!number || !text) return res.status(400).json({ error: 'number and text required' });
  if (!sock || state !== 'connected') return res.status(503).json({ error: 'WhatsApp not connected' });
  try {
    const jid = number.includes('@') ? number : `${number.replace(/[^0-9]/g, '')}@s.whatsapp.net`;
    const tmpFile = `/tmp/reply_${Date.now()}.ogg`;
    const ttsCmd = `edge-tts --voice de-DE-KatjaNeural --text "${text.replace(/"/g, '\\"')}" --write-media ${tmpFile}`;
    require('child_process').execSync(ttsCmd, { timeout: 60000 });
    const audioBuffer = fs.readFileSync(tmpFile);
    const result = await sock.sendMessage(jid, { audio: audioBuffer, mimetype: 'audio/ogg; codecs=opus', ptt: true });
    fs.unlinkSync(tmpFile);
    res.json({ success: true, id: result.key.id, sent_text: text });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(3002, () => {
  console.log('[WA-API] Listening on http://localhost:3002');
  startWhatsApp();
});
